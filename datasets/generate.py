"""Reproducible synthetic datasets: `python datasets/generate.py` (fixed seed, see ADR 0009)."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "simulator"))

from sentinelle_simulator.datasets import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main(["--out", str(ROOT / "datasets"), *sys.argv[1:]]))
