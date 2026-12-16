"""Reproducible labeled datasets (fixed seed): `labeled/` mixes attacks and traffic, `control/` is benign only."""

from __future__ import annotations

import argparse
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.benign import generate_benign
from sentinelle_simulator.model import LabeledLine
from sentinelle_simulator.scenarios import SCENARIOS, run_scenario
from sentinelle_simulator.writer import write_dataset

DEFAULT_SEED = 20261216
DURATION = timedelta(hours=2)
INSTANCES_PER_SCENARIO = 10
VARIANT_PLAN: dict[str, list[str]] = {
    "brute-force": ["ssh"] * 7 + ["web"] * 2 + ["slow"],
    "directory-scan": ["default"] * 9 + ["slow"],
}


def build_labeled(seed: int = DEFAULT_SEED) -> list[LabeledLine]:
    rng = random.Random(seed)
    start = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    end = start + DURATION
    used_ips: set[str] = set()
    lines = generate_benign(rng, start, end, sessions_per_hour=90, tricky={"forgetful_user": 1}, used_ips=used_ips)
    attacker_ips: set[str] = set()
    for scenario_id in SCENARIOS:
        variants = VARIANT_PLAN.get(scenario_id, ["default"] * INSTANCES_PER_SCENARIO)
        for index, variant in enumerate(variants, start=1):
            ip = cat.random_ip(rng, cat.ATTACKER_NETWORK, exclude=attacker_ips)
            attacker_ips.add(ip)
            at = start + timedelta(seconds=rng.uniform(300, DURATION.total_seconds() - 1500))
            lines += run_scenario(scenario_id, rng, at, ip, variant=variant, instance_id=f"{scenario_id}-{index:02d}")
    return lines


def build_control(seed: int = DEFAULT_SEED) -> list[LabeledLine]:
    rng = random.Random(seed + 1)
    start = datetime(2026, 12, 2, 8, 0, tzinfo=UTC)
    return generate_benign(
        rng,
        start,
        start + DURATION,
        sessions_per_hour=90,
        tricky={"forgetful_user": 2, "service_retry": 1, "shared_nat": 1, "link_checker": 1},
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Génère les jeux de données synthétiques étiquetés")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    args = parser.parse_args(argv)
    for name, lines in (("labeled", build_labeled(args.seed)), ("control", build_control(args.seed))):
        counts = write_dataset(lines, args.out / name)
        print(f"{name}: " + ", ".join(f"{file}={count}" for file, count in counts.items()))
    return 0
