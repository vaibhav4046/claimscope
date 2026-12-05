"""Reader for the DfT road safety data guide (xlsx), used to verify the code lookups.

The workbook is a zip of XML parts. Only one sheet (the code list) matters and it needs no
styles or formulas, so a few lines of zipfile and ElementTree replace a spreadsheet dependency.
"""

from __future__ import annotations

import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree as ET

MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
NS = {"m": MAIN_NS}
CODE_LIST_SHEET = "xl/worksheets/sheet1.xml"
SHARED_STRINGS = "xl/sharedStrings.xml"
COLUMN_LETTERS = re.compile(r"[A-Z]+")
# The real 2024 guide's largest part is 377 KB uncompressed, so this cap leaves a wide margin
# while stopping a zip bomb long before it fills memory.
MAX_MEMBER_BYTES = 16 * 1024 * 1024


@dataclass(frozen=True)
class GuideCode:
    """One row of the guide code list, for example ``collision``, ``road_type``, ``6``."""

    table: str
    field: str
    code: str
    label: str


def _is_unsafe_name(name: str) -> bool:
    """True for absolute paths, drive letters, backslashes, NUL bytes and ``..`` segments."""
    return (
        name.startswith("/")
        or "\\" in name
        or "\x00" in name
        or ":" in name
        or ".." in name.split("/")
    )


def _reject_unsafe_names(archive: zipfile.ZipFile) -> None:
    """Refuse an archive holding a traversal-style member name.

    Nothing is extracted to disk, but a workbook never contains such names, so refusing them
    keeps a crafted file from ever reaching the parser.
    """
    for info in archive.infolist():
        if _is_unsafe_name(info.filename):
            raise RuntimeError(f"data guide contains an unsafe member name {info.filename!r}")


def _read_member(archive: zipfile.ZipFile, name: str) -> bytes:
    """Read one member, never more than the cap, whatever the zip headers claim."""
    try:
        with archive.open(name) as handle:
            data = handle.read(MAX_MEMBER_BYTES + 1)
    except (KeyError, zipfile.BadZipFile) as error:
        raise RuntimeError(f"data guide member {name} is missing or corrupt") from error
    if len(data) > MAX_MEMBER_BYTES:
        raise RuntimeError(f"data guide member {name} is over the size limit")
    return data


def _shared_strings(archive: zipfile.ZipFile) -> list[str]:
    root = ET.fromstring(_read_member(archive, SHARED_STRINGS))
    return [
        "".join(node.text or "" for node in item.iter(f"{{{MAIN_NS}}}t"))
        for item in root.findall("m:si", NS)
    ]


def _row_cells(row: ET.Element, strings: list[str]) -> dict[str, str]:
    cells: dict[str, str] = {}
    for cell in row.findall("m:c", NS):
        value = cell.find("m:v", NS)
        if value is None or value.text is None:
            continue
        text = strings[int(value.text)] if cell.get("t") == "s" else value.text
        column = COLUMN_LETTERS.match(cell.get("r", ""))
        if column:
            cells[column.group(0)] = text
    return cells


def read_guide(path: Path) -> list[GuideCode]:
    """Parse the guide code list. Rows without a code (plain field notes) are skipped."""
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as error:
        raise RuntimeError(f"cannot open data guide {path}") from error
    with archive:
        _reject_unsafe_names(archive)
        strings = _shared_strings(archive)
        sheet = ET.fromstring(_read_member(archive, CODE_LIST_SHEET))
    codes: list[GuideCode] = []
    for row in sheet.findall(".//m:row", NS)[1:]:
        cells = _row_cells(row, strings)
        if {"A", "B", "C", "D"} <= cells.keys():
            codes.append(GuideCode(cells["A"], cells["B"], cells["C"].strip(), cells["D"].strip()))
    if not codes:
        raise RuntimeError(f"data guide {path} holds no code list rows")
    return codes
