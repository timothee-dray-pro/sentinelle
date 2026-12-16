"""Agent configuration: YAML file + environment overrides (secrets only come from the environment)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from sentinelle_agent.models import SourceType


class SourceConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: Path
    type: SourceType
    host: str = Field(min_length=1, max_length=255)


class RetryConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_delay: float = Field(default=0.5, gt=0)
    factor: float = Field(default=2.0, ge=1)
    max_delay: float = Field(default=30.0, gt=0)


class AgentConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    server_url: HttpUrl
    api_key_env: str = "SENTINELLE_AGENT_KEY"
    state_file: Path = Path("runtime/agent-state.json")
    heartbeat_file: Path = Path("runtime/agent-heartbeat")
    batch_size: int = Field(default=200, ge=1, le=500)
    flush_interval: float = Field(default=1.0, gt=0)
    poll_interval: float = Field(default=0.5, gt=0)
    queue_max: int = Field(default=5000, ge=1)
    request_timeout: float = Field(default=10.0, gt=0)
    start_at: Literal["beginning", "end"] = "beginning"
    retry: RetryConfig = RetryConfig()
    sources: list[SourceConfig] = Field(min_length=1)

    def api_key(self) -> str:
        key = os.environ.get(self.api_key_env, "")
        if len(key) < 32:
            raise ValueError(f"environment variable {self.api_key_env} must hold an agent key (>= 32 chars)")
        return key


def load_config(path: str | Path) -> AgentConfig:
    data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ValueError("agent configuration must be a mapping")
    if url := os.environ.get("SENTINELLE_SERVER_URL"):
        data["server_url"] = url
    return AgentConfig.model_validate(data)
