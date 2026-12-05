"""Synthetic STATS19 files and a tiny guide workbook shared by the stats19 tests."""

from __future__ import annotations

import csv
import zipfile
from pathlib import Path

import duckdb

from claimscope.stats19.build import build_tables, connect

COLLISION_FIELDS = (
    "collision_index",
    "collision_year",
    "date",
    "time",
    "longitude",
    "latitude",
    "police_force",
    "collision_severity",
    "number_of_vehicles",
    "number_of_casualties",
    "road_type",
    "speed_limit",
    "junction_detail_historic",
    "junction_detail",
    "light_conditions",
    "weather_conditions",
    "did_police_officer_attend_scene_of_accident",
)
VEHICLE_FIELDS = (
    "collision_index",
    "vehicle_reference",
    "vehicle_type",
    "age_of_driver",
    "age_of_vehicle",
    "engine_capacity_cc",
)
CASUALTY_FIELDS = (
    "collision_index",
    "vehicle_reference",
    "casualty_reference",
    "casualty_class",
    "age_of_casualty",
    "casualty_severity",
)


def collision(index: str, **fields: str) -> dict[str, str]:
    row = {
        "collision_index": index,
        "collision_year": "2022",
        "date": "10/03/2022",
        "time": "08:30",
        "longitude": "-1.500000",
        "latitude": "53.800000",
        "police_force": "1",
        "collision_severity": "3",
        "number_of_vehicles": "2",
        "number_of_casualties": "1",
        "road_type": "6",
        "speed_limit": "30",
        "junction_detail_historic": "3",
        "junction_detail": "-1",
        "light_conditions": "1",
        "weather_conditions": "1",
        "did_police_officer_attend_scene_of_accident": "1",
    }
    return {**row, **fields}


COLLISIONS = [
    collision("C1"),
    collision("C1", collision_year="2023"),
    collision("C2", date="11/03/2022", speed_limit="99", road_type="3", police_force="20"),
    collision("C3", date="not a date"),
    collision(
        "C4",
        collision_year="2024",
        date="05/05/2024",
        junction_detail_historic="-1",
        junction_detail="13",
        police_force="99",
        collision_severity="1",
        did_police_officer_attend_scene_of_accident="2",
    ),
    collision("C5", date="12/03/2022", longitude="-0.100000", latitude="51.500000", time="23:10"),
]
VEHICLES = [
    {"collision_index": "C1", "vehicle_reference": "1", "vehicle_type": "9"},
    {"collision_index": "C1", "vehicle_reference": "2", "vehicle_type": "9"},
    {"collision_index": "C1", "vehicle_reference": "3", "vehicle_type": "3"},
    {"collision_index": "C2", "vehicle_reference": "1", "vehicle_type": "8"},
    {"collision_index": "C2", "vehicle_reference": "1", "vehicle_type": "8"},
    {"collision_index": "C3", "vehicle_reference": "1", "vehicle_type": "9"},
]
CASUALTIES = [
    {
        "collision_index": "C1",
        "vehicle_reference": "1",
        "casualty_reference": "1",
        "casualty_class": "1",
    },
    {
        "collision_index": "C1",
        "vehicle_reference": "1",
        "casualty_reference": "2",
        "casualty_class": "2",
    },
    {
        "collision_index": "C1",
        "vehicle_reference": "3",
        "casualty_reference": "3",
        "casualty_class": "1",
    },
    {
        "collision_index": "C1",
        "vehicle_reference": "0",
        "casualty_reference": "4",
        "casualty_class": "3",
    },
    {
        "collision_index": "C2",
        "vehicle_reference": "1",
        "casualty_reference": "1",
        "casualty_class": "1",
    },
]


def write_csv(path: Path, fields: tuple[str, ...], rows: list[dict[str, str]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, restval="-1")
        writer.writeheader()
        writer.writerows(rows)


def write_raw_folder(folder: Path) -> Path:
    """Raw files named like the DfT downloads: the first year holds every row."""
    folder.mkdir(parents=True, exist_ok=True)
    write_csv(
        folder / "dft-road-casualty-statistics-collision-2022.csv", COLLISION_FIELDS, COLLISIONS
    )
    write_csv(folder / "dft-road-casualty-statistics-vehicle-2022.csv", VEHICLE_FIELDS, VEHICLES)
    write_csv(
        folder / "dft-road-casualty-statistics-casualty-2022.csv", CASUALTY_FIELDS, CASUALTIES
    )
    return folder


def built_connection(folder: Path) -> duckdb.DuckDBPyConnection:
    con = connect()
    build_tables(con, write_raw_folder(folder))
    return con


def write_guide(path: Path, rows: list[tuple[str, str, str, str]]) -> Path:
    """A minimal xlsx: a header row plus code list rows of (table, field, code, label)."""
    strings: list[str] = []

    def shared(text: str) -> int:
        if text not in strings:
            strings.append(text)
        return strings.index(text)

    sheet_rows = [f'<row r="1"><c r="A1" t="s"><v>{shared("table")}</v></c></row>']
    for number, row in enumerate(rows, start=2):
        cells = "".join(
            f'<c r="{column}{number}" t="s"><v>{shared(text)}</v></c>'
            for column, text in zip("ABCD", row, strict=True)
        )
        sheet_rows.append(f'<row r="{number}">{cells}</row>')
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    sheet = f'<worksheet xmlns="{main}"><sheetData>{"".join(sheet_rows)}</sheetData></worksheet>'
    table = "".join(f"<si><t>{text}</t></si>" for text in strings)
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("xl/worksheets/sheet1.xml", sheet)
        archive.writestr("xl/sharedStrings.xml", f'<sst xmlns="{main}">{table}</sst>')
    return path
