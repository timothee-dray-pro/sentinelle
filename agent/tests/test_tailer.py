from __future__ import annotations

import os
from pathlib import Path

from sentinelle_agent.tailer import FileTailer, Position, StateStore


def _append(path: Path, text: str) -> None:
    with path.open("a", encoding="utf-8") as handle:
        handle.write(text)


def _texts(tailer: FileTailer) -> list[str]:
    return [line.text for line in tailer.poll()]


def test_reads_appended_lines_and_buffers_partial(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("one\ntwo\n")
    tailer = FileTailer(log)
    assert _texts(tailer) == ["one", "two"]
    _append(log, "thr")
    assert _texts(tailer) == []
    _append(log, "ee\r\n")
    lines = tailer.poll()
    assert [line.text for line in lines] == ["three"]
    assert lines[0].offset == log.stat().st_size


def test_missing_file_is_picked_up_when_created(tmp_path: Path) -> None:
    log = tmp_path / "late.log"
    tailer = FileTailer(log, start_at_end=True)
    assert tailer.poll() == []
    log.write_text("first\n")
    assert _texts(tailer) == ["first"]


def test_start_at_end_skips_existing_content(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("old\n")
    tailer = FileTailer(log, start_at_end=True)
    assert tailer.poll() == []
    _append(log, "new\n")
    assert _texts(tailer) == ["new"]


def test_rotation_by_rename_drains_old_file_then_reads_new(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("1\n")
    tailer = FileTailer(log)
    assert _texts(tailer) == ["1"]
    _append(log, "2\n3")  # last line of the old file has no newline
    log.rename(tmp_path / "a.log.1")
    log.write_text("4\n")
    assert _texts(tailer) == ["2", "3", "4"]
    assert tailer.rotations == 1
    _append(log, "5\n")
    assert _texts(tailer) == ["5"]


def test_rotated_away_without_new_file_keeps_old_handle(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("1\n")
    tailer = FileTailer(log)
    assert _texts(tailer) == ["1"]
    log.rename(tmp_path / "a.log.1")
    with (tmp_path / "a.log.1").open("a") as handle:
        handle.write("late\n")
    assert _texts(tailer) == ["late"]


def test_copytruncate_restarts_from_zero(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("aaaa\nbbbb\n")
    tailer = FileTailer(log)
    assert _texts(tailer) == ["aaaa", "bbbb"]
    with log.open("w") as handle:
        handle.write("c\n")
    assert _texts(tailer) == ["c"]


def test_resume_from_saved_position(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("1\n2\n")
    first = FileTailer(log)
    lines = first.poll()
    first.close()
    _append(log, "3\n")
    resumed = FileTailer(log, Position(lines[-1].inode, lines[-1].offset))
    assert _texts(resumed) == ["3"]


def test_resume_after_rotation_while_stopped(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("1\n2\n")
    first = FileTailer(log)
    position = first.poll(max_lines=1)[0]
    first.close()
    log.rename(tmp_path / "a.log.1")
    log.write_text("3\n")
    resumed = FileTailer(log, Position(position.inode, position.offset))
    assert _texts(resumed) == ["2", "3"]


def test_resume_with_unknown_inode_reads_from_start(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("x\n")
    tailer = FileTailer(log, Position(inode=1, offset=999))
    assert _texts(tailer) == ["x"]


def test_max_lines_keeps_the_rest_pending(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_text("".join(f"{i}\n" for i in range(5)))
    tailer = FileTailer(log)
    assert [line.text for line in tailer.poll(max_lines=2)] == ["0", "1"]
    assert [line.text for line in tailer.poll(max_lines=10)] == ["2", "3", "4"]


def test_very_long_line_is_truncated(tmp_path: Path) -> None:
    log = tmp_path / "a.log"
    log.write_bytes(b"x" * (200 * 1024))
    lines = FileTailer(log).poll()
    assert lines
    assert all(len(line.text) <= 64 * 1024 for line in lines)


def test_state_store_roundtrip_and_corruption(tmp_path: Path) -> None:
    store = StateStore(tmp_path / "sub" / "state.json")
    assert store.load() == {}
    store.save({"/a": Position(inode=5, offset=10)})
    assert store.load() == {"/a": Position(inode=5, offset=10)}
    (tmp_path / "sub" / "state.json").write_text("{not json")
    assert store.load() == {}
    (tmp_path / "sub" / "state.json").write_text('{"/a": {"inode": "x"}}')
    assert store.load() == {}
    assert not any(name.endswith(".tmp") for name in os.listdir(tmp_path / "sub"))
