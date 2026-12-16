"""Labeled log line: the unit produced by scenarios and benign traffic generators."""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Literal

SourceType = Literal["web", "auth", "app"]

LOG_FILES: dict[SourceType, str] = {"web": "access.log", "auth": "auth.log", "app": "app.log"}


@dataclass(frozen=True)
class LabeledLine:
    source: SourceType
    timestamp: datetime
    text: str
    is_attack: bool
    scenario_id: str | None = None
    instance_id: str | None = None
    technique: str | None = None
    benign_kind: str | None = None

    def shifted(self, delta: timedelta, text: str) -> LabeledLine:
        return replace(self, timestamp=self.timestamp + delta, text=text)
