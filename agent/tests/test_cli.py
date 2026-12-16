from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from sentinelle_agent.cli import build_parser, main
from sentinelle_agent.config import load_config


def _write_config(tmp_path: Path) -> Path:
    config = tmp_path / "agent.yaml"
    config.write_text(
        "server_url: http://localhost:4000\n"
        f"heartbeat_file: {tmp_path / 'hb'}\n"
        "sources:\n"
        f"  - {{path: {tmp_path / 'a.log'}, type: web, host: w}}\n"
    )
    return config


def test_normalize_outputs_json_lines(fixtures_dir: Path, capsys: pytest.CaptureFixture[str]) -> None:
    code = main(
        [
            "normalize",
            "--source",
            "web",
            "--file",
            str(fixtures_dir / "access.log"),
            "--host",
            "web-01",
            "--id-prefix",
            "access",
        ]
    )
    captured = capsys.readouterr()
    events = [json.loads(line) for line in captured.out.splitlines()]
    assert code == 0
    assert [event["id"] for event in events] == ["access-000001", "access-000002", "access-000003", "access-000004"]
    assert "1 unparsable line" in captured.err


def test_normalize_auth_with_reference_time(fixtures_dir: Path, capsys: pytest.CaptureFixture[str]) -> None:
    main(
        [
            "normalize",
            "--source",
            "auth",
            "--file",
            str(fixtures_dir / "auth.log"),
            "--host",
            "h",
            "--id-prefix",
            "auth",
            "--reference-time",
            "2027-01-02T00:00:00+00:00",
        ]
    )
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert events[-1]["timestamp"].startswith("2026-12-16")


def test_healthcheck(tmp_path: Path) -> None:
    config = _write_config(tmp_path)
    assert main(["healthcheck", "--config", str(config)]) == 1
    (tmp_path / "hb").write_text(str(time.time()))
    assert main(["healthcheck", "--config", str(config)]) == 0
    (tmp_path / "hb").write_text(str(time.time() - 120))
    assert main(["healthcheck", "--config", str(config)]) == 1


def test_config_env_override_and_api_key(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    config_path = _write_config(tmp_path)
    monkeypatch.setenv("SENTINELLE_SERVER_URL", "http://server:4000")
    config = load_config(config_path)
    assert str(config.server_url) == "http://server:4000/"
    monkeypatch.setenv("SENTINELLE_AGENT_KEY", "short")
    with pytest.raises(ValueError):
        config.api_key()
    monkeypatch.setenv("SENTINELLE_AGENT_KEY", "snt_" + "x" * 40)
    assert config.api_key().startswith("snt_")


def test_config_must_be_a_mapping(tmp_path: Path) -> None:
    bad = tmp_path / "bad.yaml"
    bad.write_text("- just\n- a list\n")
    with pytest.raises(ValueError):
        load_config(bad)


def test_parser_requires_a_command() -> None:
    with pytest.raises(SystemExit):
        build_parser().parse_args([])
