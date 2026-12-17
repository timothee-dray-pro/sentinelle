from __future__ import annotations

import random
from datetime import UTC, datetime, timedelta

import pytest
from sentinelle_agent.parsers import parse_line

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.scenarios import SCENARIOS, run_scenario

START = datetime(2026, 12, 16, 10, 0, tzinfo=UTC)


@pytest.mark.parametrize("scenario_id", list(SCENARIOS))
def test_every_scenario_produces_valid_labeled_lines(scenario_id: str) -> None:
    lines = run_scenario(scenario_id, random.Random(1), START, "203.0.113.10")
    assert len(lines) >= 4
    scenario = SCENARIOS[scenario_id]
    for line in lines:
        assert line.is_attack
        assert line.technique == scenario.technique
        assert line.scenario_id == scenario_id
        event = parse_line(line.source, line.text, "h")  # the agent must understand every generated line
        assert abs((event.timestamp - line.timestamp).total_seconds()) < 1
        if event.ip is not None and line.source != "app":
            assert event.ip == "203.0.113.10"
    timestamps = [line.timestamp for line in lines]
    assert timestamps == sorted(timestamps)


@pytest.mark.parametrize(("scenario_id", "variant"), [(s.id, v) for s in SCENARIOS.values() for v in s.variants])
def test_every_variant_runs(scenario_id: str, variant: str) -> None:
    assert run_scenario(scenario_id, random.Random(2), START, "203.0.113.11", variant=variant)


def test_generation_is_reproducible() -> None:
    first = run_scenario("sql-injection", random.Random(42), START, "203.0.113.1")
    second = run_scenario("sql-injection", random.Random(42), START, "203.0.113.1")
    assert [line.text for line in first] == [line.text for line in second]


def test_brute_force_shape() -> None:
    lines = run_scenario("brute-force", random.Random(3), START, "203.0.113.2")
    assert len(lines) >= 20
    assert all("Failed password" in line.text for line in lines)
    assert lines[-1].timestamp - lines[0].timestamp < timedelta(seconds=120)


def test_slow_brute_force_stays_below_window() -> None:
    lines = run_scenario("brute-force", random.Random(3), START, "203.0.113.2", variant="slow")
    per_minute = max(
        sum(1 for o in lines if timedelta(0) <= o.timestamp - line.timestamp < timedelta(seconds=60)) for line in lines
    )
    assert per_minute < 10


def test_spraying_targets_many_accounts() -> None:
    lines = run_scenario("password-spraying", random.Random(4), START, "203.0.113.3")
    users = {line.text.split('"user": "')[1].split('"')[0] for line in lines if line.source == "app"}
    assert len(users) >= 15


def test_success_after_failures_ends_with_success() -> None:
    lines = run_scenario("success-after-failures", random.Random(5), START, "203.0.113.4")
    accepted = [i for i, line in enumerate(lines) if "Accepted password" in line.text]
    assert accepted
    assert sum("Failed password" in line.text for line in lines[: accepted[0]]) >= 5


def test_exfiltration_targets_only_private_addresses() -> None:
    lines = run_scenario("exfiltration", random.Random(6), START, "203.0.113.5")
    outbound = [parse_line("app", line.text, "h") for line in lines if line.source == "app"]
    assert outbound
    for event in outbound:
        assert str(event.meta["dest_ip"]).startswith(("10.", "172.16.", "192.168.", "169.254.", "127."))


def test_rejects_non_documentation_ip_and_unknown_variant() -> None:
    with pytest.raises(ValueError, match="RFC 5737"):
        run_scenario("brute-force", random.Random(1), START, "8.8.8.8")
    with pytest.raises(ValueError, match="variant"):
        run_scenario("brute-force", random.Random(1), START, "203.0.113.1", variant="nope")


def test_random_ip_respects_exclusions() -> None:
    rng = random.Random(0)
    seen: set[str] = set()
    for _ in range(50):
        ip = cat.random_ip(rng, cat.ATTACKER_NETWORK, exclude=seen)
        assert ip not in seen
        seen.add(ip)
    assert cat.is_documentation_ip("192.0.2.1")
    assert not cat.is_documentation_ip("10.0.0.1")
    assert not cat.is_documentation_ip("nope")


@pytest.mark.parametrize("scenario_id", sorted(SCENARIOS))
def test_every_scenario_survives_many_live_seeds(scenario_id: str) -> None:
    # The live simulator uses an unseeded RNG: a sample size drawn above the size of a
    # catalog list made directory-scan fail about once in 31 runs (HTTP 500).
    for seed in range(300):
        for variant in SCENARIOS[scenario_id].variants:
            assert run_scenario(scenario_id, random.Random(seed), START, "203.0.113.12", variant=variant)
