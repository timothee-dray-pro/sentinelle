from __future__ import annotations

import json
from pathlib import Path

import pytest
from flask.testing import FlaskClient

from sentinelle_simulator.app import create_app


@pytest.fixture
def client(tmp_path: Path) -> FlaskClient:
    app = create_app(tmp_path / "logs", tmp_path / "truth")
    app.testing = True
    return app.test_client()


def test_health_ready_and_metrics(client: FlaskClient) -> None:
    assert client.get("/health").json == {"status": "ok", "service": "simulator"}
    assert client.get("/ready").status_code == 200
    metrics = client.get("/metrics")
    assert metrics.status_code == 200
    assert b"simulator_scenario_runs_total" in metrics.data


def test_lists_seven_scenarios(client: FlaskClient) -> None:
    scenarios = client.get("/scenarios").json
    assert isinstance(scenarios, list)
    assert len(scenarios) == 7
    assert {s["technique"] for s in scenarios} >= {"T1110", "T1110.003", "T1190", "T1090"}


def test_run_writes_logs_and_ground_truth_separately(client: FlaskClient, tmp_path: Path) -> None:
    response = client.post("/scenarios/brute-force/run", json={"attacker_ip": "203.0.113.77"})
    assert response.status_code == 201
    body = response.json
    assert body is not None
    assert body["attacker_ip"] == "203.0.113.77"
    assert body["technique"] == "T1110"
    auth = (tmp_path / "logs" / "auth.log").read_text().splitlines()
    assert len(auth) == body["lines"]
    assert "203.0.113.77" in auth[0]
    truth = [json.loads(line) for line in (tmp_path / "truth" / "labels.jsonl").read_text().splitlines()]
    assert all(entry["run_id"] == body["run_id"] and entry["is_attack"] for entry in truth)
    assert "203.0.113.77" not in (tmp_path / "truth" / "labels.jsonl").read_text()
    runs = client.get("/runs").json
    assert runs is not None
    assert runs[0]["run_id"] == body["run_id"]


def test_run_rejects_unknown_scenario_variant_and_real_ips(client: FlaskClient) -> None:
    assert client.post("/scenarios/nope/run").status_code == 404
    assert client.post("/scenarios/brute-force/run", json={"variant": "zzz"}).status_code == 400
    bad_ip = client.post("/scenarios/brute-force/run", json={"attacker_ip": "8.8.8.8"})
    assert bad_ip.status_code == 400
    assert bad_ip.json is not None
    assert "RFC 5737" in json.dumps(bad_ip.json, ensure_ascii=False)
    assert client.post("/scenarios/brute-force/run", json={"unexpected": 1}).status_code == 400


def test_live_timestamps_end_now(client: FlaskClient, tmp_path: Path) -> None:
    client.post("/scenarios/directory-scan/run")
    truth = [json.loads(line) for line in (tmp_path / "truth" / "labels.jsonl").read_text().splitlines()]
    from datetime import UTC, datetime

    last = max(datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00")) for entry in truth)
    assert abs((datetime.now(UTC) - last).total_seconds()) < 5


def test_benign_traffic_endpoint(client: FlaskClient, tmp_path: Path) -> None:
    response = client.post("/traffic/benign", json={"minutes": 5})
    assert response.status_code == 201
    assert (tmp_path / "logs" / "access.log").exists()
    assert client.post("/traffic/benign", json={"minutes": 0}).status_code == 400


def test_security_headers_and_request_id(client: FlaskClient) -> None:
    response = client.get("/health", headers={"X-Request-Id": "abc"})
    assert response.headers["X-Request-Id"] == "abc"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
