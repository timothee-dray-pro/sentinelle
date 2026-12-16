from __future__ import annotations

import json
import logging

import pytest

from sentinelle_agent.logging_setup import JsonFormatter, setup_logging


def test_json_formatter_includes_service_level_and_extras() -> None:
    record = logging.LogRecord("sentinelle.agent", logging.WARNING, __file__, 1, "hello %s", ("world",), None)
    record.queued = 3
    entry = json.loads(JsonFormatter("agent").format(record))
    assert entry["msg"] == "hello world"
    assert entry["level"] == "warning"
    assert entry["service"] == "agent"
    assert entry["queued"] == 3
    assert entry["time"].endswith("Z")


def test_exception_is_serialized() -> None:
    try:
        raise RuntimeError("boom")
    except RuntimeError:
        import sys

        record = logging.LogRecord("x", logging.ERROR, __file__, 1, "failed", None, sys.exc_info())
    assert "RuntimeError: boom" in json.loads(JsonFormatter("agent").format(record))["error"]


def test_setup_logging_installs_json_handler(capsys: pytest.CaptureFixture[str]) -> None:
    setup_logging("agent", "info")
    logging.getLogger("t").info("ready", extra={"sources": 3})
    line = capsys.readouterr().err.strip().splitlines()[-1]
    assert json.loads(line)["sources"] == 3
