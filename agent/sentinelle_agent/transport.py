"""Batch shipping to `POST /api/events` with exponential backoff and a bounded local queue."""

from __future__ import annotations

import logging
import random
from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from enum import Enum

import httpx

from sentinelle_agent.models import Event

log = logging.getLogger("sentinelle.agent.transport")


class BoundedQueue[T]:
    """FIFO with a hard capacity: producers must stop reading (backpressure) when it is full."""

    def __init__(self, maxsize: int) -> None:
        if maxsize <= 0:
            raise ValueError("maxsize must be positive")
        self.maxsize = maxsize
        self._items: deque[T] = deque()

    def __len__(self) -> int:
        return len(self._items)

    @property
    def free(self) -> int:
        return self.maxsize - len(self._items)

    def put(self, item: T) -> bool:
        if len(self._items) >= self.maxsize:
            return False
        self._items.append(item)
        return True

    def extend(self, items: Iterable[T]) -> int:
        added = 0
        for item in items:
            if not self.put(item):
                break
            added += 1
        return added

    def peek(self, count: int) -> list[T]:
        return [self._items[i] for i in range(min(count, len(self._items)))]

    def drop(self, count: int) -> None:
        for _ in range(min(count, len(self._items))):
            self._items.popleft()


@dataclass(frozen=True)
class BackoffPolicy:
    base_delay: float = 0.5
    factor: float = 2.0
    max_delay: float = 30.0
    jitter: float = 0.1

    def delay(self, attempt: int, rng: random.Random | None = None) -> float:
        """Delay before retry number `attempt` (1-based): base * factor^(attempt-1), capped, +/- jitter."""
        raw = min(self.max_delay, self.base_delay * (self.factor ** max(0, attempt - 1)))
        if self.jitter <= 0:
            return raw
        spread = raw * self.jitter
        return max(0.0, raw + (rng or random).uniform(-spread, spread))


class SendOutcome(Enum):
    OK = "ok"
    RETRY = "retry"
    DROP = "drop"  # the server rejected the payload itself: retrying would never succeed


@dataclass(frozen=True)
class SendResult:
    outcome: SendOutcome
    status_code: int | None = None
    retry_after: float | None = None
    detail: str = ""


class EventShipper:
    def __init__(self, client: httpx.Client, server_url: str, api_key: str) -> None:
        self._client = client
        self._url = server_url.rstrip("/") + "/api/events"
        self._headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    def send(self, events: list[Event]) -> SendResult:
        payload = {"events": [event.to_wire() for event in events]}
        try:
            response = self._client.post(self._url, json=payload, headers=self._headers)
        except httpx.HTTPError as exc:
            return SendResult(SendOutcome.RETRY, detail=f"{type(exc).__name__}: {exc}")
        code = response.status_code
        if 200 <= code < 300:
            return SendResult(SendOutcome.OK, status_code=code)
        if code == 429 or code >= 500 or code in (401, 403):
            # 401/403: the key may be rotated by an admin; keep data and retry slowly.
            retry_after = _parse_retry_after(response.headers.get("Retry-After"))
            return SendResult(SendOutcome.RETRY, status_code=code, retry_after=retry_after, detail=response.text[:200])
        return SendResult(SendOutcome.DROP, status_code=code, detail=response.text[:500])


def _parse_retry_after(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None
