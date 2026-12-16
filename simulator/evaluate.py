"""Entry point: `python simulator/evaluate.py` writes docs/evaluation.md and fails if thresholds are not met."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from sentinelle_simulator.evaluation import main

if __name__ == "__main__":
    raise SystemExit(main())
