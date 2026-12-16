"""Writing labeled lines: versioned datasets (offline) and live log files watched by the agent."""

from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Iterable
from dataclasses import asdict
from pathlib import Path

from sentinelle_simulator.model import LOG_FILES, LabeledLine


def _label(line: LabeledLine) -> dict[str, object]:
    data = asdict(line)
    data.pop("text")
    data.pop("source")
    data["timestamp"] = line.timestamp.isoformat().replace("+00:00", "Z")
    return {k: v for k, v in data.items() if v is not None}


def write_dataset(lines: Iterable[LabeledLine], out_dir: Path) -> dict[str, int]:
    """Write `access.log`, `auth.log`, `app.log` (sorted by time) and `labels.jsonl` (ground truth, by line)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    ordered = sorted(lines, key=lambda line: (line.timestamp, line.source, line.text))
    counts: dict[str, int] = {}
    with (out_dir / "labels.jsonl").open("w", encoding="utf-8") as labels:
        for source, filename in LOG_FILES.items():
            number = 0
            with (out_dir / filename).open("w", encoding="utf-8") as handle:
                for line in ordered:
                    if line.source != source:
                        continue
                    number += 1
                    handle.write(line.text + "\n")
                    labels.write(
                        json.dumps({"file": filename, "line": number, **_label(line)}, ensure_ascii=False) + "\n"
                    )
            counts[filename] = number
    return counts


class LiveWriter:
    """Appends lines to the watched log directory and the ground truth to a separate, unwatched directory."""

    def __init__(self, log_dir: Path, truth_dir: Path) -> None:
        self.log_dir = log_dir
        self.truth_dir = truth_dir
        self._lock = threading.Lock()

    def ready(self) -> bool:
        try:
            self.log_dir.mkdir(parents=True, exist_ok=True)
            self.truth_dir.mkdir(parents=True, exist_ok=True)
            probe = self.log_dir / ".write-probe"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
        except OSError:
            return False
        return True

    def append(self, lines: list[LabeledLine], run_id: str) -> dict[str, int]:
        ordered = sorted(lines, key=lambda line: line.timestamp)
        counts = dict.fromkeys(LOG_FILES.values(), 0)
        with self._lock:
            self.log_dir.mkdir(parents=True, exist_ok=True)
            self.truth_dir.mkdir(parents=True, exist_ok=True)
            handles = {source: (self.log_dir / name).open("a", encoding="utf-8") for source, name in LOG_FILES.items()}
            try:
                with (self.truth_dir / "labels.jsonl").open("a", encoding="utf-8") as truth:
                    for line in ordered:
                        handles[line.source].write(line.text + "\n")
                        counts[LOG_FILES[line.source]] += 1
                        digest = hashlib.sha256(line.text.encode()).hexdigest()
                        truth.write(
                            json.dumps(
                                {"run_id": run_id, "file": LOG_FILES[line.source], "sha256": digest, **_label(line)},
                                ensure_ascii=False,
                            )
                            + "\n"
                        )
            finally:
                for handle in handles.values():
                    handle.close()
        return counts
