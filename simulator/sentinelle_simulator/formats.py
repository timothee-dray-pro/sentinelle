"""Formatting helpers reproducing nginx Combined Log Format, rsyslog auth.log and JSON app logs."""

from __future__ import annotations

import json
from datetime import UTC, datetime

from sentinelle_simulator.model import LabeledLine, SourceType


def _utc(ts: datetime) -> datetime:
    return ts.astimezone(UTC)


def iso(ts: datetime) -> str:
    return _utc(ts).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def web_line(
    ts: datetime,
    ip: str,
    method: str,
    path: str,
    status: int,
    size: int,
    *,
    user: str = "-",
    referer: str = "-",
    agent: str = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
) -> str:
    stamp = _utc(ts).strftime("%d/%b/%Y:%H:%M:%S +0000")
    return f'{ip} - {user} [{stamp}] "{method} {path} HTTP/1.1" {status} {size} "{referer}" "{agent}"'


def auth_line(ts: datetime, host: str, program: str, pid: int, message: str) -> str:
    stamp = _utc(ts).isoformat(timespec="microseconds")
    return f"{stamp} {host} {program}[{pid}]: {message}"


def sudo_line(ts: datetime, host: str, user: str, command: str) -> str:
    stamp = _utc(ts).isoformat(timespec="microseconds")
    return f"{stamp} {host} sudo:    {user} : TTY=pts/0 ; PWD=/home/{user} ; USER=root ; COMMAND={command}"


def app_line(ts: datetime, host: str, event: str, level: str = "info", **fields: object) -> str:
    payload: dict[str, object] = {"ts": iso(ts), "level": level, "host": host, "event": event}
    payload.update({k: v for k, v in fields.items() if v is not None})
    return json.dumps(payload, ensure_ascii=False, separators=(", ", ": "))


def render(source: SourceType, ts: datetime, text: str) -> LabeledLine:
    """Shortcut used by generators that label lines later."""
    return LabeledLine(source=source, timestamp=ts, text=text, is_attack=False)
