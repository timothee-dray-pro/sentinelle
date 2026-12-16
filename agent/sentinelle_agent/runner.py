"""Main agent loop: tail sources -> normalize -> bounded queue -> batched shipping -> commit offsets."""

from __future__ import annotations

import hashlib
import logging
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from sentinelle_agent.config import AgentConfig, SourceConfig
from sentinelle_agent.models import Event
from sentinelle_agent.parsers import ParseError, parse_line
from sentinelle_agent.tailer import FileTailer, Position, StateStore, TailedLine
from sentinelle_agent.transport import BackoffPolicy, BoundedQueue, EventShipper, SendOutcome

log = logging.getLogger("sentinelle.agent")


def event_id(host: str, line: TailedLine) -> str:
    """Deterministic id: re-sending the same line after a crash is deduplicated by the server."""
    digest = hashlib.sha256(f"{host}|{line.path}|{line.inode}|{line.offset}".encode()).hexdigest()
    return digest[:32]


@dataclass
class Pending:
    event: Event
    path: str
    position: Position


@dataclass
class AgentStats:
    lines_read: int = 0
    parse_errors: int = 0
    events_sent: int = 0
    batches_dropped: int = 0
    send_failures: int = 0
    positions: dict[str, Position] = field(default_factory=dict)


class Agent:
    def __init__(
        self,
        config: AgentConfig,
        shipper: EventShipper,
        *,
        clock: Callable[[], float] = time.monotonic,
        rng: random.Random | None = None,
    ) -> None:
        self.config = config
        self.shipper = shipper
        self.clock = clock
        self.rng = rng or random.Random()  # noqa: S311 - retry jitter, not security-sensitive
        self.state = StateStore(config.state_file)
        self.stats = AgentStats(positions=self.state.load())
        self.queue: BoundedQueue[Pending] = BoundedQueue(config.queue_max)
        self.policy = BackoffPolicy(config.retry.base_delay, config.retry.factor, config.retry.max_delay)
        self.tailers: list[tuple[SourceConfig, FileTailer]] = [
            (
                source,
                FileTailer(
                    source.path, self.stats.positions.get(str(source.path)), start_at_end=config.start_at == "end"
                ),
            )
            for source in config.sources
        ]
        self._attempt = 0
        self._next_attempt = 0.0
        self._oldest_enqueued: float | None = None

    # ------------------------------------------------------------------ reading
    def read_sources(self) -> int:
        added = 0
        for source, tailer in self.tailers:
            if self.queue.free <= 0:
                break  # backpressure: the log files themselves are the overflow buffer
            for line in tailer.poll(max_lines=self.queue.free):
                self.stats.lines_read += 1
                position = Position(line.inode, line.offset)
                if not line.text.strip():
                    self.stats.positions[str(source.path)] = position
                    continue
                try:
                    event = parse_line(source.type, line.text, source.host)
                except ParseError as exc:
                    self.stats.parse_errors += 1
                    log.warning("unparsable line", extra={"source": str(source.path), "reason": str(exc)[:200]})
                    if not len(self.queue):
                        self.stats.positions[str(source.path)] = position
                    continue
                event = event.model_copy(update={"id": event_id(source.host, line)})
                self.queue.put(Pending(event, str(source.path), position))
                added += 1
        if added and self._oldest_enqueued is None:
            self._oldest_enqueued = self.clock()
        return added

    # ------------------------------------------------------------------ shipping
    def _batch_ready(self, now: float) -> bool:
        if not len(self.queue):
            return False
        if len(self.queue) >= self.config.batch_size:
            return True
        return self._oldest_enqueued is not None and now - self._oldest_enqueued >= self.config.flush_interval

    def flush(self, *, force: bool = False) -> bool:
        """Send one batch if due. Returns True when a batch left the queue (sent or dropped)."""
        now = self.clock()
        if now < self._next_attempt or not (force or self._batch_ready(now)):
            return False
        batch = self.queue.peek(self.config.batch_size)
        if not batch:
            return False
        result = self.shipper.send([item.event for item in batch])
        if result.outcome is SendOutcome.RETRY:
            self._attempt += 1
            self.stats.send_failures += 1
            delay = max(result.retry_after or 0.0, self.policy.delay(self._attempt, self.rng))
            self._next_attempt = now + delay
            log.warning(
                "server unavailable, will retry",
                extra={
                    "attempt": self._attempt,
                    "delay_s": round(delay, 2),
                    "status": result.status_code,
                    "queued": len(self.queue),
                    "detail": result.detail,
                },
            )
            return False
        if result.outcome is SendOutcome.DROP:
            self.stats.batches_dropped += 1
            log.error(
                "batch rejected by server, dropped",
                extra={"status": result.status_code, "size": len(batch), "detail": result.detail},
            )
        else:
            self.stats.events_sent += len(batch)
        self.queue.drop(len(batch))
        for item in batch:
            self.stats.positions[item.path] = item.position
        self.state.save(self.stats.positions)
        self._attempt = 0
        self._next_attempt = 0.0
        self._oldest_enqueued = self.clock() if len(self.queue) else None
        return True

    def heartbeat(self) -> None:
        path = Path(self.config.heartbeat_file)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(str(time.time()), encoding="utf-8")

    def run_once(self) -> None:
        self.read_sources()
        while self.flush():
            self.read_sources()
        self.heartbeat()

    def run_forever(self, stop: threading.Event) -> None:
        log.info(
            "agent started",
            extra={"sources": [str(s.path) for s in self.config.sources], "server": str(self.config.server_url)},
        )
        while not stop.is_set():
            self.run_once()
            stop.wait(self.config.poll_interval)
        if len(self.queue):
            self.flush(force=True)
        for _, tailer in self.tailers:
            tailer.close()
        log.info("agent stopped", extra={"sent": self.stats.events_sent, "queued": len(self.queue)})
