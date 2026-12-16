from __future__ import annotations

import json
import random
from datetime import UTC, datetime

import httpx
import pytest

from sentinelle_agent.models import Event
from sentinelle_agent.transport import BackoffPolicy, BoundedQueue, EventShipper, SendOutcome

EVENT = Event(
    timestamp=datetime(2026, 12, 16, tzinfo=UTC),
    source="auth",
    host="h",
    ip="203.0.113.1",
    user="root",
    action="login",
    status="failure",
    raw="raw",
)


def _shipper(handler: httpx.MockTransport) -> EventShipper:
    return EventShipper(httpx.Client(transport=handler), "http://server:4000/", "snt_" + "k" * 40)


def test_backoff_is_exponential_and_capped() -> None:
    policy = BackoffPolicy(base_delay=0.5, factor=2, max_delay=4, jitter=0)
    assert [policy.delay(n) for n in range(1, 6)] == [0.5, 1.0, 2.0, 4.0, 4.0]


def test_backoff_jitter_stays_in_range() -> None:
    policy = BackoffPolicy(base_delay=1, factor=2, max_delay=30, jitter=0.1)
    rng = random.Random(1)
    for _ in range(50):
        assert 3.6 <= policy.delay(3, rng) <= 4.4


def test_bounded_queue() -> None:
    queue: BoundedQueue[int] = BoundedQueue(3)
    assert queue.extend(range(5)) == 3
    assert not queue.put(9)
    assert (len(queue), queue.free) == (3, 0)
    assert queue.peek(2) == [0, 1]
    queue.drop(2)
    assert queue.peek(10) == [2]
    with pytest.raises(ValueError):
        BoundedQueue(0)


def test_send_ok_with_auth_header_and_payload() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(202, json={"accepted": 1})

    result = _shipper(httpx.MockTransport(handler)).send([EVENT])
    assert result.outcome is SendOutcome.OK
    assert str(seen[0].url) == "http://server:4000/api/events"
    assert seen[0].headers["Authorization"].startswith("Bearer snt_")
    body = json.loads(seen[0].content)
    assert body["events"][0]["timestamp"] == "2026-12-16T00:00:00Z"


@pytest.mark.parametrize("status", [500, 503, 401, 403])
def test_server_errors_are_retryable(status: int) -> None:
    result = _shipper(httpx.MockTransport(lambda _: httpx.Response(status))).send([EVENT])
    assert result.outcome is SendOutcome.RETRY
    assert result.status_code == status


def test_rate_limit_honours_retry_after() -> None:
    result = _shipper(httpx.MockTransport(lambda _: httpx.Response(429, headers={"Retry-After": "7"}))).send([EVENT])
    assert (result.outcome, result.retry_after) == (SendOutcome.RETRY, 7.0)
    result = _shipper(httpx.MockTransport(lambda _: httpx.Response(429, headers={"Retry-After": "soon"}))).send([EVENT])
    assert result.retry_after is None


def test_validation_error_drops_batch() -> None:
    result = _shipper(httpx.MockTransport(lambda _: httpx.Response(400, text="bad event"))).send([EVENT])
    assert result.outcome is SendOutcome.DROP
    assert result.detail == "bad event"


def test_network_error_is_retryable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    result = _shipper(httpx.MockTransport(handler)).send([EVENT])
    assert result.outcome is SendOutcome.RETRY
    assert "ConnectError" in result.detail
