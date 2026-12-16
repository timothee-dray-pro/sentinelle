"""Flask API of the simulator. It only writes local log files: no scenario ever opens a network connection."""

from __future__ import annotations

import logging
import os
import time
import uuid
from collections import deque
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from flask import Flask, Response, g, jsonify, request
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Histogram, generate_latest
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.live import live_benign, live_scenario
from sentinelle_simulator.logging_setup import setup_logging
from sentinelle_simulator.scenarios import SCENARIOS
from sentinelle_simulator.writer import LiveWriter

log = logging.getLogger("sentinelle.simulator")


class RunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    variant: str = Field(default="default", max_length=32)
    attacker_ip: str | None = None

    @field_validator("attacker_ip")
    @classmethod
    def _documentation_range_only(cls, value: str | None) -> str | None:
        if value is not None and not cat.is_documentation_ip(value):
            raise ValueError(
                "attacker_ip doit appartenir à une plage RFC 5737 (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24)"
            )
        return value


class BenignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    minutes: int = Field(default=30, ge=1, le=240)


@dataclass(frozen=True)
class Run:
    run_id: str
    scenario: str
    technique: str
    variant: str
    attacker_ip: str
    lines: int
    started_at: str

    def to_json(self) -> dict[str, Any]:
        return self.__dict__.copy()


def create_app(log_dir: Path | None = None, truth_dir: Path | None = None) -> Flask:
    app = Flask(__name__)
    writer = LiveWriter(
        log_dir or Path(os.environ.get("SIMULATOR_LOG_DIR", "runtime/logs")),
        truth_dir or Path(os.environ.get("SIMULATOR_TRUTH_DIR", "runtime/ground-truth")),
    )
    runs: deque[Run] = deque(maxlen=100)
    registry = CollectorRegistry()
    scenario_runs = Counter("simulator_scenario_runs_total", "Scenario runs", ["scenario"], registry=registry)
    lines_written = Counter("simulator_lines_written_total", "Lines written", ["file"], registry=registry)
    request_latency = Histogram("simulator_http_request_seconds", "Request latency", ["route"], registry=registry)
    http_errors = Counter("simulator_http_errors_total", "HTTP errors", ["route", "status"], registry=registry)

    @app.before_request
    def _start_timer() -> None:
        g.started = time.perf_counter()
        g.request_id = request.headers.get("X-Request-Id") or uuid.uuid4().hex

    @app.after_request
    def _log_request(response: Response) -> Response:
        route = request.url_rule.rule if request.url_rule else "unmatched"
        elapsed = time.perf_counter() - g.get("started", time.perf_counter())
        request_latency.labels(route).observe(elapsed)
        if response.status_code >= 400:
            http_errors.labels(route, str(response.status_code)).inc()
        response.headers["X-Request-Id"] = g.get("request_id", "")
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = "default-src 'none'"
        log.info(
            "request",
            extra={
                "request_id": g.get("request_id"),
                "method": request.method,
                "path": request.path,
                "status": response.status_code,
                "duration_ms": round(elapsed * 1000, 2),
            },
        )
        return response

    def _error(status: int, message: str, details: Any = None) -> tuple[Response, int]:
        body: dict[str, Any] = {"error": message}
        if details is not None:
            body["details"] = details
        return jsonify(body), status

    @app.get("/health")
    def health() -> Response:
        return jsonify({"status": "ok", "service": "simulator"})

    @app.get("/ready")
    def ready() -> tuple[Response, int]:
        ok = writer.ready()
        return jsonify({"status": "ready" if ok else "unavailable"}), 200 if ok else 503

    @app.get("/metrics")
    def metrics() -> Response:
        return Response(generate_latest(registry), mimetype=CONTENT_TYPE_LATEST)

    @app.get("/scenarios")
    def list_scenarios() -> Response:
        return jsonify(
            [
                {
                    "id": s.id,
                    "title": s.title,
                    "technique": s.technique,
                    "tactic": s.tactic,
                    "description": s.description,
                    "variants": list(s.variants),
                }
                for s in SCENARIOS.values()
            ]
        )

    @app.post("/scenarios/<scenario_id>/run")
    def run(scenario_id: str) -> tuple[Response, int]:
        scenario = SCENARIOS.get(scenario_id)
        if scenario is None:
            return _error(404, "scénario inconnu")
        try:
            body = RunRequest.model_validate(request.get_json(silent=True) or {})
        except ValidationError as exc:
            return _error(400, "requête invalide", exc.errors(include_url=False, include_context=False))
        variant = scenario.variants[0] if body.variant == "default" else body.variant
        if variant not in scenario.variants:
            return _error(400, f"variante inconnue, attendues : {', '.join(scenario.variants)}")
        ip, lines = live_scenario(scenario_id, variant=variant, attacker_ip=body.attacker_ip)
        run_id = lines[0].instance_id or scenario_id
        counts = writer.append(lines, run_id)
        scenario_runs.labels(scenario_id).inc()
        for file, count in counts.items():
            lines_written.labels(file).inc(count)
        record = Run(
            run_id,
            scenario_id,
            scenario.technique,
            variant,
            ip,
            len(lines),
            datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        )
        runs.appendleft(record)
        log.info("scenario written", extra={"run_id": run_id, "scenario": scenario_id, "lines": len(lines)})
        return jsonify(record.to_json()), 201

    @app.post("/traffic/benign")
    def benign() -> tuple[Response, int]:
        try:
            body = BenignRequest.model_validate(request.get_json(silent=True) or {})
        except ValidationError as exc:
            return _error(400, "requête invalide", exc.errors(include_url=False, include_context=False))
        lines = live_benign(body.minutes)
        counts = writer.append(lines, f"benign-{uuid.uuid4().hex[:8]}")
        for file, count in counts.items():
            lines_written.labels(file).inc(count)
        return jsonify({"lines": len(lines), "files": counts}), 201

    @app.get("/runs")
    def list_runs() -> Response:
        return jsonify([run.to_json() for run in runs])

    return app


def build() -> Flask:
    """Entry point for gunicorn: `gunicorn 'sentinelle_simulator.app:build()'`."""
    setup_logging("simulator", os.environ.get("LOG_LEVEL", "INFO"))
    return create_app()
