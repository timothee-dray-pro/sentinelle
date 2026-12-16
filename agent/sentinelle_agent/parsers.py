"""Parsers turning raw log lines into normalized `Event`s.

Supported formats:
- `web`: nginx / Apache Combined Log Format;
- `auth`: syslog `auth.log` (sshd, sudo, pam), with RFC 3164 or RFC 3339 timestamps;
- `app`: one JSON object per line.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from datetime import UTC, datetime
from ipaddress import ip_address
from typing import Any

from pydantic import ValidationError

from sentinelle_agent.models import MAX_RAW_LENGTH, Event, MetaValue, SourceType


class ParseError(ValueError):
    """Raised when a line does not match the expected format."""


Parser = Callable[[str, str], Event]

# 203.0.113.9 - bob [16/Dec/2026:10:00:00 +0000] "GET /a?b=c HTTP/1.1" 404 153 "-" "curl/8.0"
_COMBINED = re.compile(
    r"^(?P<ip>\S+) \S+ (?P<user>\S+) \[(?P<time>[^\]]+)\] "
    r'"(?P<request>[^"]*)" (?P<status>\d{3}) (?P<bytes>\d+|-)'
    r'(?: "(?P<referer>[^"]*)" "(?P<agent>[^"]*)")?\s*$'
)
_SYSLOG_ISO = re.compile(
    r"^(?P<time>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))\s+"
    r"(?P<host>\S+)\s+(?P<program>[\w./-]+)(?:\[(?P<pid>\d+)\])?:\s(?P<message>.*)$"
)
_SYSLOG_BSD = re.compile(
    r"^(?P<time>[A-Z][a-z]{2}\s+\d{1,2}\s\d{2}:\d{2}:\d{2})\s+"
    r"(?P<host>\S+)\s+(?P<program>[\w./-]+)(?:\[(?P<pid>\d+)\])?:\s(?P<message>.*)$"
)
_SSH_LOGIN = re.compile(
    r"^(?P<result>Failed|Accepted) (?P<method>\S+) for (?P<invalid>invalid user )?"
    r"(?P<user>\S*) from (?P<ip>\S+) port (?P<port>\d+)"
)
_SSH_INVALID_USER = re.compile(r"^Invalid user (?P<user>\S*) from (?P<ip>\S+)(?: port (?P<port>\d+))?")
_SUDO = re.compile(r"^\s*(?P<user>\S+) : .*?USER=(?P<target>\S+) ; COMMAND=(?P<command>.+)$")
_SESSION = re.compile(r"session (?P<state>opened|closed) for user (?P<user>[^\s(]+)")

_APP_KNOWN_KEYS = {
    "ts",
    "timestamp",
    "time",
    "host",
    "ip",
    "client_ip",
    "user",
    "event",
    "action",
    "outcome",
    "status",
    "path",
    "url",
}


def _clip(raw: str) -> str:
    return raw if len(raw) <= MAX_RAW_LENGTH else raw[:MAX_RAW_LENGTH]


def _valid_ip(value: str | None) -> str | None:
    if not value or value == "-":
        return None
    try:
        return str(ip_address(value))
    except ValueError:
        return None


def parse_web(line: str, host: str) -> Event:
    """Parse a Combined Log Format line."""
    raw = line.rstrip("\r\n")
    match = _COMBINED.match(raw)
    if match is None:
        raise ParseError("not a Combined Log Format line")
    try:
        timestamp = datetime.strptime(match["time"], "%d/%b/%Y:%H:%M:%S %z")
    except ValueError as exc:
        raise ParseError(f"bad timestamp: {match['time']}") from exc

    parts = match["request"].split(" ")
    if len(parts) == 3:
        method, path, protocol = parts
    elif len(parts) == 2:
        method, path, protocol = parts[0], parts[1], ""
    else:
        method, path, protocol = "", match["request"], ""
    meta: dict[str, MetaValue] = {
        "method": method or None,
        "protocol": protocol or None,
        "bytes": int(match["bytes"]) if match["bytes"] != "-" else 0,
        "referer": None if match["referer"] in (None, "-") else match["referer"],
        "user_agent": match["agent"],
    }
    user = match["user"]
    return Event(
        timestamp=timestamp,
        source="web",
        host=host,
        ip=_valid_ip(match["ip"]),
        user=None if user == "-" else user,
        action="http_request",
        status=match["status"],
        path=path or None,
        raw=_clip(raw),
        meta={k: v for k, v in meta.items() if v is not None},
    )


def _parse_syslog_time(value: str, reference: datetime) -> datetime:
    if value[0].isdigit():
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
    # RFC 3164 has no year: assume the reference year, or the previous one
    # if that would put the event more than one day in the future (Dec -> Jan rollover).
    parsed = datetime.strptime(f"{reference.year} {value}", "%Y %b %d %H:%M:%S").replace(tzinfo=UTC)
    if (parsed - reference).days >= 1:
        parsed = parsed.replace(year=reference.year - 1)
    return parsed


def parse_auth(line: str, host: str, *, reference: datetime | None = None) -> Event:
    """Parse an `auth.log` line (sshd logins, invalid users, sudo, PAM sessions)."""
    raw = line.rstrip("\r\n")
    match = _SYSLOG_ISO.match(raw) or _SYSLOG_BSD.match(raw)
    if match is None:
        raise ParseError("not a syslog line")
    timestamp = _parse_syslog_time(match["time"], reference or datetime.now(UTC))
    log_host = match["host"] or host
    program = match["program"]
    message = match["message"]
    meta: dict[str, MetaValue] = {"program": program}
    if match["pid"]:
        meta["pid"] = int(match["pid"])

    ip: str | None = None
    user: str | None = None
    action = "syslog"
    status = "info"

    if (login := _SSH_LOGIN.match(message)) is not None:
        action = "login"
        status = "success" if login["result"] == "Accepted" else "failure"
        user = login["user"] or None
        ip = _valid_ip(login["ip"])
        meta.update(
            {"method": login["method"], "port": int(login["port"]), "invalid_user": login["invalid"] is not None}
        )
    elif (invalid := _SSH_INVALID_USER.match(message)) is not None:
        action = "invalid_user"
        status = "failure"
        user = invalid["user"] or None
        ip = _valid_ip(invalid["ip"])
    elif program == "sudo" and (sudo := _SUDO.match(message)) is not None:
        action = "sudo"
        status = "success"
        user = sudo["user"]
        meta.update({"target_user": sudo["target"], "command": sudo["command"].strip()})
    elif (session := _SESSION.search(message)) is not None:
        action = f"session_{session['state']}"
        status = "success"
        user = session["user"]

    return Event(
        timestamp=timestamp,
        source="auth",
        host=log_host,
        ip=ip,
        user=user,
        action=action,
        status=status,
        path=None,
        raw=_clip(raw),
        meta=meta,
    )


def _scalar(value: Any) -> MetaValue:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)[:512]


def parse_app(line: str, host: str) -> Event:
    """Parse a JSON application log line."""
    raw = line.rstrip("\r\n")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ParseError("not a JSON line") from exc
    if not isinstance(data, dict):
        raise ParseError("JSON line is not an object")

    time_value = data.get("ts") or data.get("timestamp") or data.get("time")
    if not isinstance(time_value, str):
        raise ParseError("missing timestamp")
    try:
        timestamp = datetime.fromisoformat(time_value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ParseError(f"bad timestamp: {time_value}") from exc

    action = str(data.get("event") or data.get("action") or "log")
    status_value = data.get("outcome", data.get("status", "info"))
    path_value = data.get("path") or data.get("url")
    user_value = data.get("user")
    meta = {key: _scalar(value) for key, value in data.items() if key not in _APP_KNOWN_KEYS}
    return Event(
        timestamp=timestamp,
        source="app",
        host=str(data.get("host") or host),
        ip=_valid_ip(str(data.get("ip") or data.get("client_ip") or "")),
        user=str(user_value) if user_value not in (None, "") else None,
        action=action[:64],
        status=str(status_value)[:32],
        path=str(path_value) if path_value else None,
        raw=_clip(raw),
        meta=meta,
    )


PARSERS: dict[SourceType, Parser] = {
    "web": parse_web,
    "auth": parse_auth,
    "app": parse_app,
}


def parse_line(source: SourceType, line: str, host: str) -> Event:
    """Parse a line for the given source type, raising `ParseError` on any mismatch."""
    try:
        return PARSERS[source](line, host)
    except ValidationError as exc:
        raise ParseError(str(exc)) from exc
