from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest

from sentinelle_agent.models import Event
from sentinelle_agent.parsers import ParseError, parse_app, parse_auth, parse_line, parse_web


def _lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8").splitlines()


class TestWeb:
    def test_parses_every_field(self, fixtures_dir: Path) -> None:
        event = parse_web(_lines(fixtures_dir / "access.log")[1], "web-01")
        assert event.source == "web"
        assert event.host == "web-01"
        assert event.ip == "192.0.2.11"
        assert event.user == "alice"
        assert event.action == "http_request"
        assert event.status == "401"
        assert event.path == "/api/login"
        assert event.timestamp == datetime(2026, 12, 16, 10, 0, 1, tzinfo=UTC)
        assert event.meta["method"] == "POST"
        assert event.meta["referer"] == "https://shop.example.com/login"
        assert event.meta["bytes"] == 64

    def test_keeps_encoded_query_string_raw(self, fixtures_dir: Path) -> None:
        event = parse_web(_lines(fixtures_dir / "access.log")[2], "web-01")
        assert event.path == "/search?q=%27%20OR%201%3D1--"
        assert event.user is None
        assert "referer" not in event.meta

    def test_dash_bytes_and_traversal_path(self, fixtures_dir: Path) -> None:
        event = parse_web(_lines(fixtures_dir / "access.log")[3], "web-01")
        assert event.meta["bytes"] == 0
        assert event.path == "/../../etc/passwd"

    def test_common_log_format_without_agent(self) -> None:
        event = parse_web('192.0.2.1 - - [16/Dec/2026:10:00:00 +0100] "GET / HTTP/1.0" 200 12', "h")
        assert event.timestamp == datetime(2026, 12, 16, 9, 0, 0, tzinfo=UTC)
        assert "user_agent" not in event.meta

    def test_malformed_request_line(self) -> None:
        event = parse_web('192.0.2.1 - - [16/Dec/2026:10:00:00 +0000] "\\x16\\x03\\x01" 400 0 "-" "-"', "h")
        assert event.path == "\\x16\\x03\\x01"
        assert event.meta.get("method") is None

    def test_rejects_garbage(self, fixtures_dir: Path) -> None:
        with pytest.raises(ParseError):
            parse_web(_lines(fixtures_dir / "access.log")[4], "web-01")

    def test_rejects_bad_timestamp(self) -> None:
        with pytest.raises(ParseError):
            parse_web('192.0.2.1 - - [99/Foo/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 1 "-" "-"', "h")


class TestAuth:
    def test_failed_password(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[0], "ignored")
        assert (event.action, event.status, event.user, event.ip) == ("login", "failure", "root", "203.0.113.7")
        assert event.host == "web-01"
        assert event.meta["invalid_user"] is False
        assert event.meta["port"] == 52311
        assert event.timestamp.microsecond == 123456

    def test_failed_invalid_user(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[1], "h")
        assert event.user == "admin"
        assert event.meta["invalid_user"] is True

    def test_accepted_publickey(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[2], "h")
        assert (event.action, event.status, event.user) == ("login", "success", "alice")
        assert event.meta["method"] == "publickey"

    def test_invalid_user_probe(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[3], "h")
        assert (event.action, event.status, event.user, event.ip) == ("invalid_user", "failure", "test", "203.0.113.7")

    def test_sudo(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[4], "h")
        assert (event.action, event.user) == ("sudo", "alice")
        assert event.meta["target_user"] == "root"
        assert event.meta["command"] == "/usr/bin/apt update"

    def test_pam_session(self, fixtures_dir: Path) -> None:
        event = parse_auth(_lines(fixtures_dir / "auth.log")[5], "h")
        assert (event.action, event.user) == ("session_opened", "alice")

    def test_bsd_timestamp_uses_reference_year(self, fixtures_dir: Path) -> None:
        reference = datetime(2026, 12, 20, tzinfo=UTC)
        event = parse_auth(_lines(fixtures_dir / "auth.log")[6], "h", reference=reference)
        assert event.timestamp == datetime(2026, 12, 16, 10, 0, 6, tzinfo=UTC)
        assert event.host == "web-02"

    def test_bsd_timestamp_year_rollover(self, fixtures_dir: Path) -> None:
        # Read on Jan 2nd: a "Dec 16" line belongs to the previous year.
        event = parse_auth(_lines(fixtures_dir / "auth.log")[6], "h", reference=datetime(2027, 1, 2, tzinfo=UTC))
        assert event.timestamp.year == 2026

    def test_unknown_syslog_message(self) -> None:
        event = parse_auth("2026-12-16T10:00:00Z web-01 cron[1]: (root) CMD (run-parts)", "h")
        assert (event.action, event.status, event.ip) == ("syslog", "info", None)

    def test_rejects_garbage(self) -> None:
        with pytest.raises(ParseError):
            parse_auth("random text", "h")


class TestApp:
    def test_login_failure(self, fixtures_dir: Path) -> None:
        event = parse_app(_lines(fixtures_dir / "app.log")[1], "app-01")
        assert (event.action, event.status, event.user, event.ip) == ("login", "failure", "dave", "203.0.113.9")
        assert event.host == "app-01"
        assert event.meta == {"level": "warn", "reason": "bad_password"}

    def test_outbound_request_keeps_destination_in_meta(self, fixtures_dir: Path) -> None:
        event = parse_app(_lines(fixtures_dir / "app.log")[2], "app-01")
        assert event.action == "outbound_request"
        assert event.path == "http://169.254.169.254/latest/meta-data/"
        assert event.meta["dest_ip"] == "169.254.169.254"
        assert event.meta["tags"] == '["preview"]'

    @pytest.mark.parametrize("line", ["not json", "[1, 2]", '{"event": "x"}', '{"ts": "yesterday"}'])
    def test_rejects_invalid(self, line: str) -> None:
        with pytest.raises(ParseError):
            parse_app(line, "app-01")

    def test_invalid_ip_is_dropped(self) -> None:
        event = parse_app('{"ts": "2026-12-16T10:00:00Z", "event": "x", "ip": "not-an-ip"}', "h")
        assert event.ip is None
        assert event.status == "info"


class TestDispatch:
    def test_parse_line_routes_by_source(self, fixtures_dir: Path) -> None:
        assert parse_line("web", _lines(fixtures_dir / "access.log")[0], "w").source == "web"
        assert parse_line("auth", _lines(fixtures_dir / "auth.log")[0], "a").source == "auth"
        assert parse_line("app", _lines(fixtures_dir / "app.log")[0], "p").source == "app"

    def test_schema_violation_becomes_parse_error(self) -> None:
        line = f'192.0.2.1 - {"u" * 300} [16/Dec/2026:10:00:00 +0000] "GET / HTTP/1.1" 200 1 "-" "-"'
        with pytest.raises(ParseError):
            parse_line("web", line, "h")


class TestEvent:
    def test_naive_timestamp_is_utc_and_wire_format(self) -> None:
        event = Event(
            timestamp=datetime(2026, 12, 16, 10, 0, 0),
            source="app",
            host="h",
            ip="2001:db8::0001",
            action="x",
            status="ok",
            raw="r",
        )
        wire = event.to_wire()
        assert wire["timestamp"] == "2026-12-16T10:00:00Z"
        assert wire["ip"] == "2001:db8::1"
        assert "user" not in wire

    def test_raw_is_clipped(self) -> None:
        event = parse_app('{"ts": "2026-12-16T10:00:00Z", "event": "x", "pad": "' + "a" * 9000 + '"}', "h")
        assert len(event.raw) == 8192
