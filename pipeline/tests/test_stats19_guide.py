"""The data guide reader must stay bounded and reject traversal-style archives."""

from __future__ import annotations

import tracemalloc
import zipfile
from pathlib import Path

import pytest

from claimscope.stats19 import guide

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
STRINGS = (
    f'<sst xmlns="{MAIN}"><si><t>table</t></si><si><t>collision</t></si>'
    "<si><t>road_type</t></si><si><t>Single carriageway</t></si></sst>"
)
SHEET = (
    f'<worksheet xmlns="{MAIN}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row>'
    '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c>'
    '<c r="C2"><v>6</v></c><c r="D2" t="s"><v>3</v></c></row></sheetData></worksheet>'
)


def _workbook(path: Path, extra: dict[str, bytes] | None = None, sheet: str = SHEET) -> Path:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(guide.SHARED_STRINGS, STRINGS)
        archive.writestr(guide.CODE_LIST_SHEET, sheet)
        for name, data in (extra or {}).items():
            archive.writestr(name, data)
    return path


def test_read_guide_parses_the_code_list(tmp_path: Path) -> None:
    codes = guide.read_guide(_workbook(tmp_path / "guide.xlsx"))
    assert codes == [guide.GuideCode("collision", "road_type", "6", "Single carriageway")]


@pytest.mark.parametrize("name", ["../evil.xml", "/abs.xml", "xl/../../evil.xml", "C:/evil.xml"])
def test_archive_with_a_traversal_member_is_rejected(tmp_path: Path, name: str) -> None:
    path = _workbook(tmp_path / "guide.xlsx", {name: b"<x/>"})
    with pytest.raises(RuntimeError, match="unsafe member name"):
        guide.read_guide(path)


@pytest.mark.parametrize(
    ("name", "unsafe"),
    [
        ("xl/worksheets/sheet1.xml", False),
        ("[Content_Types].xml", False),
        ("docProps/core.xml", False),
        ("..", True),
        ("a/../b", True),
        ("/etc/passwd", True),
        ("a\\b", True),
        ("c:evil", True),
        ("nul\x00.xml", True),
    ],
)
def test_unsafe_name_detection(name: str, unsafe: bool) -> None:
    assert guide._is_unsafe_name(name) is unsafe


def test_oversize_member_is_rejected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(guide, "MAX_MEMBER_BYTES", 1024)
    padded = SHEET.replace("</sheetData>", " " * 5000 + "</sheetData>")
    path = _workbook(tmp_path / "guide.xlsx", sheet=padded)
    with pytest.raises(RuntimeError, match="size limit"):
        guide.read_guide(path)


def test_bounded_read_never_buffers_more_than_the_cap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A 32 MiB member under a 1 MiB cap must fail without holding the whole member in memory."""
    monkeypatch.setattr(guide, "MAX_MEMBER_BYTES", 1 << 20)
    path = _workbook(tmp_path / "guide.xlsx", {"docProps/big.xml": b"\0" * (32 << 20)})
    tracemalloc.start()
    try:
        with zipfile.ZipFile(path) as archive, pytest.raises(RuntimeError, match="size limit"):
            guide._read_member(archive, "docProps/big.xml")
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert peak < 8 << 20, f"peak allocation was {peak} bytes"


def test_understated_header_is_reported_as_a_corrupt_member(tmp_path: Path) -> None:
    path = _workbook(tmp_path / "guide.xlsx", {"docProps/big.xml": b"z" * 5000})
    with zipfile.ZipFile(path) as archive:
        archive.getinfo("docProps/big.xml").file_size = 10
        with pytest.raises(RuntimeError, match="corrupt"):
            guide._read_member(archive, "docProps/big.xml")


def test_missing_member_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "guide.xlsx"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr(guide.SHARED_STRINGS, STRINGS)
    with pytest.raises(RuntimeError, match="missing or corrupt"):
        guide.read_guide(path)


def test_file_that_is_not_a_zip_is_reported(tmp_path: Path) -> None:
    path = tmp_path / "guide.xlsx"
    path.write_bytes(b"not a zip")
    with pytest.raises(RuntimeError, match="cannot open data guide"):
        guide.read_guide(path)
