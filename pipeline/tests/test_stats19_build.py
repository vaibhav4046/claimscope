"""SQL cleaning of raw STATS19 CSVs: typing, deduplication, lookups, exports and the summary."""

from __future__ import annotations

import json
from pathlib import Path

import duckdb
import pytest
from test_stats19_fixtures import built_connection, write_guide

from claimscope.stats19.build import (
    build_tables,
    casualties_per_car,
    connect,
    export_interim,
    query,
)
from claimscope.stats19.guide import read_guide
from claimscope.stats19.lookups import SEVERITY, verify_against_guide
from claimscope.stats19.summary import bin_hexes, build_summary, write_summary


@pytest.fixture
def con(tmp_path: Path) -> duckdb.DuckDBPyConnection:
    return built_connection(tmp_path / "raw")


def collisions(con: duckdb.DuckDBPyConnection) -> dict[str, tuple[object, ...]]:
    rows = con.execute(
        "SELECT collision_index, severity, speed_limit, junction_detail, police_force, "
        "police_attended, hour, road_type FROM collisions"
    ).fetchall()
    return {row[0]: row[1:] for row in rows}


def test_duplicates_and_bad_dates_are_dropped(con: duckdb.DuckDBPyConnection) -> None:
    assert sorted(collisions(con)) == ["C1", "C2", "C4", "C5"]


def test_invalid_speed_limit_becomes_null(con: duckdb.DuckDBPyConnection) -> None:
    assert collisions(con)["C2"][1] is None
    assert collisions(con)["C1"][1] == 30


def test_codes_are_resolved_to_guide_labels(con: duckdb.DuckDBPyConnection) -> None:
    c1 = collisions(con)["C1"]
    assert c1[0] == "slight"
    assert c1[2] == "T or staggered junction"
    assert c1[3] == "Metropolitan Police"
    assert c1[4] is True
    assert c1[5] == 8
    assert c1[6] == "Single carriageway"


def test_new_junction_code_falls_back_to_historic_label(con: duckdb.DuckDBPyConnection) -> None:
    c4 = collisions(con)["C4"]
    assert c4[2] == "T or staggered junction"
    assert c4[0] == "fatal"
    assert c4[3] == "Police Scotland"
    assert c4[4] is False


def test_vehicles_and_casualties_keep_only_known_collisions(
    con: duckdb.DuckDBPyConnection,
) -> None:
    vehicles = con.execute("SELECT COUNT(*) FROM vehicles").fetchone()
    casualties = con.execute("SELECT COUNT(*) FROM casualties").fetchone()
    assert vehicles == (4,)
    assert casualties == (5,)


def test_casualties_per_car_counts_injured_occupants(con: duckdb.DuckDBPyConnection) -> None:
    shares = casualties_per_car(con)
    by_count = {share.casualties: share for share in shares}
    assert [share.vehicles for share in shares] == [1, 1, 1]
    assert sum(share.share for share in shares) == pytest.approx(1.0)
    assert by_count[2].share == pytest.approx(1 / 3)


def test_export_writes_parquet_and_json(con: duckdb.DuckDBPyConnection, tmp_path: Path) -> None:
    written = export_interim(con, tmp_path / "interim")
    assert {path.suffix for path in written.values()} == {".parquet", ".json"}
    payload = json.loads(written["casualties_per_car"].read_text(encoding="utf-8"))
    assert [row["casualties"] for row in payload] == [0, 1, 2]


def test_summary_matches_the_tables_and_serialises_in_camel_case(
    con: duckdb.DuckDBPyConnection, tmp_path: Path
) -> None:
    summary = build_summary(con)
    assert summary.totals.collisions == 4
    assert summary.totals.vehicles == 4
    assert len(summary.hour_by_dow) == 7
    assert all(len(row) == 24 for row in summary.hour_by_dow)
    assert sum(sum(row) for row in summary.hour_by_dow) == 4
    path = write_summary(summary, tmp_path / "summary.json")
    payload = json.loads(path.read_text(encoding="utf-8"))
    assert {"bySeverityYear", "hourByDow", "casualtiesPerCar", "topForces"} <= payload.keys()
    assert sum(hex_cell["count"] for hex_cell in payload["hexes"]) == 4


def test_hex_cap_is_respected_by_growing_the_cell_size(con: duckdb.DuckDBPyConnection) -> None:
    fine = bin_hexes(con, max_cells=100)
    coarse = bin_hexes(con, max_cells=1)
    assert len(fine) > len(coarse) == 1
    assert sum(cell.count for cell in coarse) == 4


def test_missing_raw_files_are_reported(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        build_tables(connect(), tmp_path)


def test_query_binds_named_parameters(con: duckdb.DuckDBPyConnection) -> None:
    rows = query(con, "top_forces", {"top": 1})
    assert len(rows) == 1


def test_guide_round_trip_and_mismatch_detection(tmp_path: Path) -> None:
    rows = [
        ("collision", "collision_severity", str(code), label) for code, label in SEVERITY.items()
    ]
    guide = read_guide(write_guide(tmp_path / "guide.xlsx", rows))
    assert len(guide) == 3
    problems = verify_against_guide(guide)
    assert not [problem for problem in problems if "collision_severity" in problem]
    assert any("road_type" in problem for problem in problems)
    renamed = [(*row[:3], "Wrong") for row in rows]
    changed = verify_against_guide(read_guide(write_guide(tmp_path / "other.xlsx", renamed)))
    assert any("collision_severity code 1" in problem for problem in changed)


def test_unreadable_guide_is_an_error(tmp_path: Path) -> None:
    bad = tmp_path / "bad.xlsx"
    bad.write_text("not a zip", encoding="utf-8")
    with pytest.raises(RuntimeError):
        read_guide(bad)
