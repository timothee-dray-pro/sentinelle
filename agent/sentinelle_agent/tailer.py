"""`tail -F` equivalent: follows a file across rotation and truncation, resumable from a saved position."""

from __future__ import annotations

import json
import os
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

CHUNK_SIZE = 64 * 1024
MAX_LINE_BYTES = 64 * 1024


@dataclass(frozen=True)
class Position:
    """Byte offset just after the last line handed out, in the file identified by `inode`."""

    inode: int
    offset: int


@dataclass(frozen=True)
class TailedLine:
    text: str
    path: str
    inode: int
    offset: int  # byte offset right after this line (checkpoint value)


class FileTailer:
    """Follows one log file.

    - new content is read incrementally, only complete lines are returned;
    - rotation by rename (inode change) is detected: the old file is drained, then the new one is read from 0;
    - truncation (copytruncate) is detected when the size drops below the read offset;
    - on restart, `position` resumes reading; if the file was rotated meanwhile, the rotated sibling
      (`<name>.1`) is drained first when its inode matches.
    """

    def __init__(self, path: str | Path, position: Position | None = None, *, start_at_end: bool = False) -> None:
        self.path = Path(path)
        self._resume = position
        self._start_at_end = start_at_end
        self._handle: BinaryIO | None = None
        self._inode = 0
        self._read_offset = 0  # bytes consumed from the handle (including buffered partial line)
        self._buffer = b""
        self._pending: deque[TailedLine] = deque()
        self._drain_first: Path | None = None
        self.rotations = 0

    # ------------------------------------------------------------------ opening
    def _open(self, path: Path, offset: int) -> bool:
        try:
            handle = path.open("rb")
        except FileNotFoundError:
            return False
        stat = os.fstat(handle.fileno())
        if offset > stat.st_size:
            offset = 0
        handle.seek(offset)
        self._handle = handle
        self._inode = stat.st_ino
        self._read_offset = offset
        self._buffer = b""
        return True

    def _open_initial(self) -> bool:
        resume, self._resume = self._resume, None
        if resume is not None:
            try:
                current = self.path.stat()
            except FileNotFoundError:
                current = None
            if current is not None and current.st_ino == resume.inode:
                return self._open(self.path, resume.offset)
            rotated = self.path.with_name(self.path.name + ".1")
            try:
                if rotated.stat().st_ino == resume.inode:
                    self._drain_first = self.path
                    return self._open(rotated, resume.offset)
            except FileNotFoundError:
                pass
            return self._open(self.path, 0)
        start_at_end, self._start_at_end = self._start_at_end, False
        if start_at_end:
            try:
                return self._open(self.path, self.path.stat().st_size)
            except FileNotFoundError:
                return False  # created later: it will be read from the beginning
        return self._open(self.path, 0)

    # ------------------------------------------------------------------ reading
    def _read_available(self) -> None:
        if self._handle is None:
            return
        path_str = str(self.path)
        while True:
            chunk = self._handle.read(CHUNK_SIZE)
            if not chunk:
                return
            self._buffer += chunk
            consumed_before_buffer = self._read_offset
            while True:
                newline = self._buffer.find(b"\n")
                if newline < 0:
                    break
                line, self._buffer = self._buffer[:newline], self._buffer[newline + 1 :]
                consumed_before_buffer += newline + 1
                self._pending.append(
                    TailedLine(
                        text=line.rstrip(b"\r").decode("utf-8", errors="replace"),
                        path=path_str,
                        inode=self._inode,
                        offset=consumed_before_buffer,
                    )
                )
            self._read_offset = consumed_before_buffer
            if len(self._buffer) > MAX_LINE_BYTES:
                # Pathological line without newline: emit it truncated rather than buffering forever.
                self._read_offset += len(self._buffer)
                self._pending.append(
                    TailedLine(
                        text=self._buffer[:MAX_LINE_BYTES].decode("utf-8", errors="replace"),
                        path=path_str,
                        inode=self._inode,
                        offset=self._read_offset,
                    )
                )
                self._buffer = b""

    def _flush_partial(self) -> None:
        """At the end of a rotated file, a trailing line without newline is still a line."""
        if self._buffer:
            self._read_offset += len(self._buffer)
            self._pending.append(
                TailedLine(
                    text=self._buffer.decode("utf-8", errors="replace").rstrip("\r"),
                    path=str(self.path),
                    inode=self._inode,
                    offset=self._read_offset,
                )
            )
            self._buffer = b""

    def _check_rotation(self) -> bool:
        """Return True when the handle was switched to a new file."""
        if self._handle is None:
            return False
        if self._drain_first is not None:
            self._flush_partial()
            self._handle.close()
            self._drain_first = None
            self.rotations += 1
            return self._open(self.path, 0)
        try:
            stat = self.path.stat()
        except FileNotFoundError:
            return False  # rotated away, new file not created yet: keep the old handle
        if stat.st_ino != self._inode:
            self._flush_partial()
            self._handle.close()
            self._handle = None
            self.rotations += 1
            return self._open(self.path, 0)
        if stat.st_size < self._read_offset + len(self._buffer):
            # copytruncate: start over from the beginning of the same inode.
            self._handle.seek(0)
            self._read_offset = 0
            self._buffer = b""
            self.rotations += 1
            return True
        return False

    def poll(self, max_lines: int | None = None) -> list[TailedLine]:
        """Return up to `max_lines` new complete lines (all of them when `max_lines` is None)."""
        if self._handle is None and not self._open_initial():
            return []
        if not self._pending:
            for _ in range(3):  # follow at most a few rotations per poll
                self._read_available()
                if not self._check_rotation():
                    break
        count = len(self._pending) if max_lines is None else min(max_lines, len(self._pending))
        return [self._pending.popleft() for _ in range(count)]

    def close(self) -> None:
        if self._handle is not None:
            self._handle.close()
            self._handle = None


class StateStore:
    """Persists committed positions as JSON, written atomically."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)

    def load(self) -> dict[str, Position]:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (FileNotFoundError, json.JSONDecodeError):
            return {}
        positions: dict[str, Position] = {}
        if isinstance(data, dict):
            for key, value in data.items():
                if (
                    isinstance(value, dict)
                    and isinstance(value.get("inode"), int)
                    and isinstance(value.get("offset"), int)
                ):
                    positions[key] = Position(inode=value["inode"], offset=value["offset"])
        return positions

    def save(self, positions: dict[str, Position]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(self.path.name + ".tmp")
        payload = {key: {"inode": pos.inode, "offset": pos.offset} for key, pos in positions.items()}
        tmp.write_text(json.dumps(payload, indent=2, sort_keys=True), encoding="utf-8")
        os.replace(tmp, self.path)
