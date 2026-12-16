from __future__ import annotations

import json
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sentinelle_agent.parsers import parse_line

from sentinelle_simulator.benign import TRICKY_KINDS, generate_benign
from sentinelle_simulator.datasets import build_control, build_labeled
from sentinelle_simulator.datasets import main as datasets_main

START = datetime(2026, 12, 16, 8, 0, tzinfo=UTC)


def test_benign_traffic_is_benign_parsable_and_in_range() -> None:
    end = START + timedelta(minutes=20)
    lines = generate_benign(random.Random(1), START, end, sessions_per_hour=60, tricky=dict.fromkeys(TRICKY_KINDS, 1))
    assert len(lines) > 100
    kinds = {line.benign_kind for line in lines}
    assert {"monitoring", "browsing", "forgetful_user", "service_retry", "shared_nat", "link_checker"} <= kinds
    for line in lines:
        assert not line.is_attack
        assert START <= line.timestamp <= end
        parse_line(line.source, line.text, "h")


def test_unknown_tricky_kind_is_rejected() -> None:
    with pytest.raises(ValueError):
        generate_benign(random.Random(1), START, START + timedelta(minutes=5), tricky={"nope": 1})


def test_datasets_are_reproducible_and_labeled() -> None:
    first = build_labeled(7)
    assert [line.text for line in first] == [line.text for line in build_labeled(7)]
    instances = {line.instance_id for line in first if line.is_attack}
    assert len(instances) == 70
    assert not any(line.is_attack for line in build_control(7))


def test_dataset_files_and_ground_truth(tmp_path: Path) -> None:
    assert datasets_main(["--out", str(tmp_path), "--seed", "11"]) == 0
    labels = [json.loads(raw) for raw in (tmp_path / "labeled" / "labels.jsonl").read_text().splitlines()]
    access = (tmp_path / "labeled" / "access.log").read_text().splitlines()
    assert sum(1 for label in labels if label["file"] == "access.log") == len(access)
    assert {"file", "line", "timestamp", "is_attack"} <= set(labels[0])
    assert all("text" not in label for label in labels)
