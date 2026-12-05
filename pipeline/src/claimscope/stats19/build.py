"""Build the cleaned STATS19 tables with DuckDB and export them as parquet.

All transformation logic lives in the SQL files next to this module. Python only registers the
small code lookups, runs the files in order and writes the results.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import duckdb
from pydantic import BaseModel

from claimscope.stats19 import lookups

SQL_DIR = Path(__file__).parent / "sql"
RAW_CSV_PATTERN = "dft-road-casualty-statistics-{kind}-[0-9][0-9][0-9][0-9].csv"
TABLES = ("collisions", "vehicles", "casualties")
CASUALTIES_PER_CAR_FILE = "stats19_casualties_per_car.json"


class CarCasualtyShare(BaseModel):
    """Share of car-type vehicles with exactly ``casualties`` injured occupants."""

    casualties: int
    vehicles: int
    share: float


def load_sql(name: str) -> str:
    return (SQL_DIR / f"{name}.sql").read_text(encoding="utf-8")


def query(
    con: duckdb.DuckDBPyConnection, name: str, params: Mapping[str, object] | None = None
) -> list[tuple[Any, ...]]:
    """Run one named SQL file and return all rows."""
    try:
        return con.execute(load_sql(name), dict(params or {})).fetchall()
    except duckdb.Error as error:
        raise RuntimeError(f"sql/{name}.sql failed: {error}") from error


def _register_lookup(
    con: duckdb.DuckDBPyConnection,
    table: str,
    columns: str,
    rows: Sequence[tuple[object, ...]],
) -> None:
    con.execute(f"CREATE OR REPLACE TABLE {table} ({columns})")
    marks = ", ".join("?" for _ in columns.split(","))
    con.executemany(f"INSERT INTO {table} VALUES ({marks})", rows)


def register_lookups(con: duckdb.DuckDBPyConnection) -> None:
    """Expose the code lookups to SQL as small tables named lk_*."""

    def pairs(mapping: Mapping[int, str]) -> Sequence[tuple[object, ...]]:
        return list(mapping.items())

    code_label = "code INTEGER, label VARCHAR"
    _register_lookup(con, "lk_severity", code_label, pairs(lookups.SEVERITY))
    _register_lookup(con, "lk_road_type", code_label, pairs(lookups.ROAD_TYPE))
    _register_lookup(con, "lk_light", code_label, pairs(lookups.LIGHT_CONDITIONS))
    _register_lookup(con, "lk_weather", code_label, pairs(lookups.WEATHER))
    _register_lookup(con, "lk_junction", code_label, pairs(lookups.JUNCTION_DETAIL))
    _register_lookup(con, "lk_police_force", code_label, pairs(lookups.POLICE_FORCE))
    _register_lookup(
        con,
        "lk_junction_new",
        "code INTEGER, historic_code INTEGER",
        list(lookups.JUNCTION_DETAIL_NEW_TO_HISTORIC.items()),
    )
    _register_lookup(
        con,
        "lk_vehicle_type",
        "code INTEGER, label VARCHAR, is_car BOOLEAN",
        [(c, n, c in lookups.CAR_TYPE_CODES) for c, n in lookups.VEHICLE_TYPE.items()],
    )
    _register_lookup(
        con,
        "lk_casualty_class",
        "code INTEGER, label VARCHAR, is_occupant BOOLEAN",
        [
            (c, n, c in lookups.CASUALTY_CLASS_OCCUPANT_CODES)
            for c, n in lookups.CASUALTY_CLASS.items()
        ],
    )


def connect() -> duckdb.DuckDBPyConnection:
    """Fresh in-memory database with the lookup tables registered."""
    con = duckdb.connect()
    register_lookups(con)
    return con


def build_tables(con: duckdb.DuckDBPyConnection, raw_folder: Path) -> None:
    """Create the collisions, vehicles and casualties tables from raw CSVs in ``raw_folder``."""
    for kind in ("collision", "vehicle", "casualty"):
        pattern = (raw_folder / RAW_CSV_PATTERN.format(kind=kind)).as_posix()
        if not list(raw_folder.glob(RAW_CSV_PATTERN.format(kind=kind))):
            raise FileNotFoundError(f"no {kind} CSV files matching {pattern}")
        quoted = pattern.replace("'", "''")
        con.execute(
            f"CREATE OR REPLACE VIEW raw_{kind} AS "
            f"SELECT * FROM read_csv('{quoted}', all_varchar=true, union_by_name=true)"
        )
    for table in TABLES:
        con.execute(load_sql(table))


def casualties_per_car(con: duckdb.DuckDBPyConnection) -> list[CarCasualtyShare]:
    rows = query(con, "casualties_per_car")
    return [CarCasualtyShare(casualties=c, vehicles=v, share=s) for c, v, s in rows]


def export_interim(con: duckdb.DuckDBPyConnection, interim_folder: Path) -> dict[str, Path]:
    """Write one parquet file per table plus the casualties-per-car distribution."""
    interim_folder.mkdir(parents=True, exist_ok=True)
    written: dict[str, Path] = {}
    for table in TABLES:
        target = interim_folder / f"{table}.parquet"
        quoted = target.as_posix().replace("'", "''")
        con.execute(f"COPY {table} TO '{quoted}' (FORMAT parquet, COMPRESSION zstd)")
        written[table] = target
    shares = casualties_per_car(con)
    per_car = interim_folder / CASUALTIES_PER_CAR_FILE
    per_car.write_text(
        json.dumps([s.model_dump() for s in shares], indent=2) + "\n", encoding="utf-8"
    )
    written["casualties_per_car"] = per_car
    return written
