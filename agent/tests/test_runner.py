from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

import httpx
import pytest

from sentinelle_agent.config import AgentConfig
from sentinelle_agent.runner import Agent, event_id
from sentinelle_agent.tailer import TailedLine
from sentinelle_agent.transport import EventShipper

AUTH_FAIL = "2026-12-16T10:00:{sec:02d}+00:00 web-01 sshd[1]: Failed password for root from 203.0.113.7 port 1 ssh2\n"


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


class FakeServer:
    """Fails `fail_times` requests with `fail_status`, then accepts everything."""

    def __init__(self, fail_times: int = 0, fail_status: int = 503) -> None:
        self.fail_times = fail_times
        self.fail_status = fail_status
        self.received: list[dict[str, Any]] = []
        self.calls = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls += 1
        if self.calls <= self.fail_times:
            return httpx.Response(self.fail_status)
        self.received.extend(json.loads(request.content)["events"])
        return httpx.Response(202)


def _config(tmp_path: Path, **overrides: Any) -> AgentConfig:
    data: dict[str, Any] = {
        "server_url": "http://server:4000",
        "state_file": str(tmp_path / "state.json"),
        "heartbeat_file": str(tmp_path / "heartbeat"),
        "batch_size": 3,
        "flush_interval": 1.0,
        "queue_max": 100,
        "retry": {"base_delay": 1, "factor": 2, "max_delay": 8},
        "sources": [{"path": str(tmp_path / "auth.log"), "type": "auth", "host": "web-01"}],
    }
    data.update(overrides)
    return AgentConfig.model_validate(data)


def _agent(tmp_path: Path, server: FakeServer, clock: FakeClock, **overrides: Any) -> Agent:
    client = httpx.Client(transport=httpx.MockTransport(server))
    return Agent(_config(tmp_path, **overrides), EventShipper(client, "http://server:4000", "k" * 40), clock=clock)


def _write(tmp_path: Path, count: int, start: int = 0) -> None:
    with (tmp_path / "auth.log").open("a") as handle:
        for sec in range(start, start + count):
            handle.write(AUTH_FAIL.format(sec=sec))


def test_full_batches_are_sent_and_offsets_committed(tmp_path: Path) -> None:
    _write(tmp_path, 6)
    server, clock = FakeServer(), FakeClock()
    agent = _agent(tmp_path, server, clock)
    agent.run_once()
    assert len(server.received) == 6
    assert server.received[0]["action"] == "login"
    assert len({event["id"] for event in server.received}) == 6
    state = json.loads((tmp_path / "state.json").read_text())
    assert state[str(tmp_path / "auth.log")]["offset"] == (tmp_path / "auth.log").stat().st_size
    assert (tmp_path / "heartbeat").exists()


def test_partial_batch_waits_for_flush_interval(tmp_path: Path) -> None:
    _write(tmp_path, 2)
    server, clock = FakeServer(), FakeClock()
    agent = _agent(tmp_path, server, clock)
    agent.run_once()
    assert server.calls == 0
    clock.now += 1.5
    agent.run_once()
    assert len(server.received) == 2


def test_retries_with_exponential_backoff_then_commits(tmp_path: Path) -> None:
    _write(tmp_path, 3)
    server, clock = FakeServer(fail_times=2), FakeClock()
    agent = _agent(tmp_path, server, clock)
    agent.rng.seed(0)
    agent.run_once()
    assert server.calls == 1
    assert not (tmp_path / "state.json").exists()  # nothing committed while the server is down
    clock.now += 0.5
    agent.run_once()
    assert server.calls == 1  # still inside the first backoff delay (~1 s)
    clock.now += 1.0
    agent.run_once()
    assert server.calls == 2
    clock.now += 2.5
    agent.run_once()
    assert server.calls == 3
    assert len(server.received) == 3
    assert agent.stats.send_failures == 2
    assert (tmp_path / "state.json").exists()


def test_restart_resumes_without_duplicates(tmp_path: Path) -> None:
    _write(tmp_path, 3)
    server, clock = FakeServer(), FakeClock()
    _agent(tmp_path, server, clock).run_once()
    _write(tmp_path, 3, start=10)
    restarted = _agent(tmp_path, server, clock)
    restarted.run_once()
    assert len(server.received) == 6
    assert len({event["id"] for event in server.received}) == 6


def test_unsent_events_are_resent_after_crash(tmp_path: Path) -> None:
    _write(tmp_path, 3)
    down = FakeServer(fail_times=100)
    clock = FakeClock()
    _agent(tmp_path, down, clock).run_once()
    assert down.received == []
    up = FakeServer()
    _agent(tmp_path, up, clock).run_once()
    assert len(up.received) == 3


def test_backpressure_stops_reading_when_queue_is_full(tmp_path: Path) -> None:
    _write(tmp_path, 10)
    server, clock = FakeServer(fail_times=100), FakeClock()
    agent = _agent(tmp_path, server, clock, queue_max=4, batch_size=50)
    agent.run_once()
    assert len(agent.queue) == 4
    agent.read_sources()
    assert len(agent.queue) == 4
    assert agent.stats.lines_read == 4


def test_rejected_batch_is_dropped_and_skipped(tmp_path: Path) -> None:
    _write(tmp_path, 3)
    server, clock = FakeServer(fail_times=1, fail_status=400), FakeClock()
    agent = _agent(tmp_path, server, clock)
    agent.run_once()
    assert agent.stats.batches_dropped == 1
    assert len(agent.queue) == 0
    assert (tmp_path / "state.json").exists()


def test_parse_errors_and_blank_lines_are_counted_not_sent(tmp_path: Path) -> None:
    (tmp_path / "auth.log").write_text("garbage\n\n" + AUTH_FAIL.format(sec=1))
    server, clock = FakeServer(), FakeClock()
    agent = _agent(tmp_path, server, clock, batch_size=1)
    agent.run_once()
    assert agent.stats.parse_errors == 1
    assert len(server.received) == 1


def test_run_forever_stops_and_flushes(tmp_path: Path) -> None:
    _write(tmp_path, 2)
    server, clock = FakeServer(), FakeClock()
    agent = _agent(tmp_path, server, clock, poll_interval=0.01, flush_interval=60)
    stop = threading.Event()
    timer = threading.Timer(0.05, stop.set)
    timer.start()
    agent.run_forever(stop)
    timer.join()
    assert len(server.received) == 2


def test_event_id_is_deterministic() -> None:
    line = TailedLine(text="x", path="/var/log/auth.log", inode=7, offset=42)
    assert event_id("h", line) == event_id("h", line)
    assert event_id("h", line) != event_id("other", line)
    assert len(event_id("h", line)) == 32


def test_config_requires_sources(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        _config(tmp_path, sources=[])
