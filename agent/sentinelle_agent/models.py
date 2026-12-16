"""Common event schema shared by every log source (mirrors server/src/domain/event.ts)."""

from __future__ import annotations

from datetime import UTC, datetime
from ipaddress import ip_address
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

SourceType = Literal["web", "auth", "app"]
MetaValue = str | int | float | bool | None

MAX_RAW_LENGTH = 8192


class Event(BaseModel):
    """A normalized log event: `{timestamp, source, host, ip, user, action, status, path, raw}`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str | None = Field(default=None, max_length=128)
    timestamp: datetime
    source: SourceType
    host: str = Field(min_length=1, max_length=255)
    ip: str | None = None
    user: str | None = Field(default=None, max_length=255)
    action: str = Field(min_length=1, max_length=64)
    status: str = Field(min_length=1, max_length=32)
    path: str | None = Field(default=None, max_length=4096)
    raw: str = Field(max_length=MAX_RAW_LENGTH)
    meta: dict[str, MetaValue] = Field(default_factory=dict)

    @field_validator("timestamp")
    @classmethod
    def _require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)

    @field_validator("ip")
    @classmethod
    def _validate_ip(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return str(ip_address(value))

    def to_wire(self) -> dict[str, object]:
        """Serialize for `POST /api/events` (ISO 8601 timestamps in UTC)."""
        data = self.model_dump(mode="json", exclude_none=True)
        data["timestamp"] = self.timestamp.astimezone(UTC).isoformat().replace("+00:00", "Z")
        return data
