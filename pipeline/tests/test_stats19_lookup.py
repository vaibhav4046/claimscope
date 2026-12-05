"""The bulk nearest-collision lookup: distance, date window, nearest choice and input order."""

from __future__ import annotations

import math
from datetime import date
from pathlib import Path

import polars as pl
import pytest
from test_stats19_fixtures import built_connection

from claimscope.stats19.build import export_interim
from claimscope.stats19.lookup import (
    METRES_PER_DEGREE,
    CollisionLookup,
    cell_reach,
    find_nearest_collisions,
)

BASE_LAT, BASE_LON = 53.8, -1.5
DAY = date(2022, 3, 10)


@pytest.fixture
def collisions_path(tmp_path: Path) -> Path:
    con = built_connection(tmp_path / "raw")
    return export_interim(con, tmp_path / "interim")["collisions"]


def north(metres: float) -> float:
    return BASE_LAT + metres / METRES_PER_DEGREE


def claims(*points: tuple[date, float]) -> pl.DataFrame:
    return pl.DataFrame(
        {
            "loss_date": [day for day, _ in points],
            "lat": [north(metres) for _, metres in points],
            "lon": [BASE_LON] * len(points),
        }
    )


def test_collision_within_range_and_window_is_found(collisions_path: Path) -> None:
    result = find_nearest_collisions(claims((DAY, 120.0)), collisions_path)
    row = result.row(0, named=True)
    assert row["found"] is True
    assert row["collision_index"] == "C1"
    assert row["distance_m"] == pytest.approx(120.0, abs=1.0)
    assert row["days_diff"] == 0
    assert row["severity"] == "slight"


def test_too_far_too_early_or_too_late_is_not_found(collisions_path: Path) -> None:
    result = find_nearest_collisions(
        claims((DAY, 800.0), (date(2022, 3, 8), 0.0), (date(2022, 3, 13), 0.0)), collisions_path
    )
    assert result["found"].to_list() == [False, False, False]
    assert result["collision_index"].null_count() == 3


def test_adjacent_day_counts_and_reports_the_difference(collisions_path: Path) -> None:
    result = find_nearest_collisions(claims((date(2022, 3, 9), 10.0)), collisions_path)
    assert result["days_diff"].to_list() == [1]


def test_nearest_of_two_candidates_wins(collisions_path: Path) -> None:
    lookup = CollisionLookup(collisions_path)
    try:
        result = lookup.nearest(
            pl.DataFrame({"loss_date": [DAY], "lat": [BASE_LAT + 0.0001], "lon": [BASE_LON]}),
            max_distance_m=5000.0,
            max_days=3,
        )
    finally:
        lookup.close()
    assert result["collision_index"].to_list() == ["C1"]


def test_results_keep_the_input_order(collisions_path: Path) -> None:
    result = find_nearest_collisions(
        claims((DAY, 5000.0), (DAY, 0.0), (DAY, 9000.0), (DAY, 30.0)), collisions_path
    )
    assert result["found"].to_list() == [False, True, False, True]


def test_missing_columns_are_rejected(collisions_path: Path) -> None:
    with pytest.raises(ValueError, match="missing columns"):
        find_nearest_collisions(pl.DataFrame({"lat": [1.0]}), collisions_path)


def test_missing_collision_file_is_reported(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        CollisionLookup(tmp_path / "nothing.parquet")


def test_cell_reach_covers_the_search_radius() -> None:
    narrowest = 0.01 * METRES_PER_DEGREE * math.cos(math.radians(61.0))
    assert cell_reach(500.0) * narrowest >= 500.0
    assert cell_reach(10.0) == 1
