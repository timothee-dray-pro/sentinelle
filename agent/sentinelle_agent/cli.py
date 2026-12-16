"""Command line: `run` (daemon), `normalize` (offline, used by the evaluation), `healthcheck`."""

from __future__ import annotations

import argparse
import json
import signal
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

import httpx

from sentinelle_agent.config import load_config
from sentinelle_agent.logging_setup import setup_logging
from sentinelle_agent.models import SourceType
from sentinelle_agent.parsers import ParseError, parse_auth, parse_line
from sentinelle_agent.runner import Agent
from sentinelle_agent.transport import EventShipper


def _cmd_run(args: argparse.Namespace) -> int:
    setup_logging("agent", args.log_level)
    config = load_config(args.config)
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    with httpx.Client(timeout=config.request_timeout) as client:
        agent = Agent(config, EventShipper(client, str(config.server_url), config.api_key()))
        agent.run_forever(stop)
    return 0


def _cmd_normalize(args: argparse.Namespace) -> int:
    source: SourceType = args.source
    reference = datetime.fromisoformat(args.reference_time) if args.reference_time else None
    errors = 0
    out = sys.stdout
    with Path(args.file).open(encoding="utf-8", errors="replace") as handle:
        for number, line in enumerate(handle, start=1):
            if not line.strip():
                continue
            try:
                if source == "auth" and reference is not None:
                    event = parse_auth(line, args.host, reference=reference)
                else:
                    event = parse_line(source, line, args.host)
            except ParseError:
                errors += 1
                continue
            event = event.model_copy(update={"id": f"{args.id_prefix}-{number:06d}"})
            out.write(json.dumps(event.to_wire(), ensure_ascii=False) + "\n")
    if errors:
        print(f"{errors} unparsable line(s) in {args.file}", file=sys.stderr)
    return 0


def _cmd_healthcheck(args: argparse.Namespace) -> int:
    config = load_config(args.config)
    try:
        age = time.time() - float(Path(config.heartbeat_file).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return 1
    return 0 if age < args.max_age else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="sentinelle-agent", description="Agent d'ingestion de journaux Sentinelle")
    sub = parser.add_subparsers(dest="command", required=True)

    run = sub.add_parser("run", help="suivre les journaux et les envoyer au serveur")
    run.add_argument("--config", required=True)
    run.add_argument("--log-level", default="INFO")
    run.set_defaults(func=_cmd_run)

    norm = sub.add_parser("normalize", help="normaliser un fichier hors ligne (JSON Lines sur stdout)")
    norm.add_argument("--source", choices=["web", "auth", "app"], required=True)
    norm.add_argument("--file", required=True)
    norm.add_argument("--host", required=True)
    norm.add_argument("--id-prefix", required=True)
    norm.add_argument("--reference-time", help="ISO 8601, année de référence des horodatages syslog RFC 3164")
    norm.set_defaults(func=_cmd_normalize)

    health = sub.add_parser("healthcheck", help="code de sortie 0 si la boucle principale tourne")
    health.add_argument("--config", required=True)
    health.add_argument("--max-age", type=float, default=30.0)
    health.set_defaults(func=_cmd_healthcheck)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    result: int = args.func(args)
    return result
