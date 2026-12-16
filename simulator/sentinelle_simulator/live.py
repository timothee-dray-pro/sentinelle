"""Live runs: scenarios and benign traffic written *now* into the log files watched by the agent."""

from __future__ import annotations

import random
import secrets
from datetime import UTC, datetime, timedelta

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.benign import generate_benign
from sentinelle_simulator.model import LabeledLine
from sentinelle_simulator.scenarios import run_scenario


def live_scenario(
    scenario_id: str,
    *,
    variant: str,
    attacker_ip: str | None,
    now: datetime | None = None,
) -> tuple[str, list[LabeledLine]]:
    """Generate a scenario whose *last* line happens now (all timestamps are in the past)."""
    now = now or datetime.now(UTC)
    seed = secrets.randbits(32)
    ip = attacker_ip or cat.random_ip(random.Random(seed), cat.ATTACKER_NETWORK)
    probe = run_scenario(scenario_id, random.Random(seed), now, ip, variant=variant)
    duration = max(line.timestamp for line in probe) - now
    start = now - duration
    run_id = f"{scenario_id}-{now.strftime('%Y%m%dT%H%M%S')}-{secrets.token_hex(3)}"
    lines = run_scenario(
        scenario_id,
        random.Random(seed),
        start,
        ip,
        variant=variant,
        instance_id=run_id,
    )
    return ip, lines


def live_benign(minutes: int, *, now: datetime | None = None) -> list[LabeledLine]:
    """Background traffic over the last `minutes` minutes, so that dashboards show realistic activity."""
    now = now or datetime.now(UTC)
    rng = random.Random(secrets.randbits(32))
    return generate_benign(rng, now - timedelta(minutes=minutes), now, sessions_per_hour=120)
