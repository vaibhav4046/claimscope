"""Bulk spatial lookup: the nearest real STATS19 collision to each (date, lat, lon).

Used by the simulator to verify claim locations and by the model stage to compute the
collision-found features. Matching runs in DuckDB: grid bucketing narrows candidates to the
neighbouring 0.01 degree cells and the same or adjacent days, then haversine picks the nearest.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Final

import duckdb
import polars as pl

from claimscope.paths import INTERIM_DIR
from claimscope.stats19.build import load_sql

COLLISIONS_PARQUET = INTERIM_DIR / "collisions.parquet"
CELL_DEG: Final = 0.01
MAX_DISTANCE_M: Final = 500.0
MAX_DAYS: Final = 1
METRES_PER_DEGREE: Final = 111_320.0
NORTHERNMOST_LAT: Final = 61.0
REQUIRED_COLUMNS: Final = ("loss_date", "lat", "lon")
RESULT_SCHEMA: Final = {
    "found": pl.Boolean,
    "collision_index": pl.String,
    "distance_m": pl.Float64,
    "days_diff": pl.Int64,
    "severity": pl.String,
    "vehicles": pl.Int64,
    "casualties": pl.Int64,
}


def cell_reach(max_distance_m: float) -> int:
    """Neighbouring cells to probe so a match cannot be missed, at the narrowest UK cell width."""
    narrowest_m = CELL_DEG * METRES_PER_DEGREE * math.cos(math.radians(NORTHERNMOST_LAT))
    return max(1, math.ceil(max_distance_m / narrowest_m))


class CollisionLookup:
    """Holds the collisions in an in-memory DuckDB table and answers bulk nearest queries."""

    def __init__(self, collisions_path: Path | None = None) -> None:
        path = collisions_path or COLLISIONS_PARQUET
        if not path.exists():
            raise FileNotFoundError(f"{path} is missing, run python -m claimscope.stats19 first")
        self._con = duckdb.connect()
        quoted = path.as_posix().replace("'", "''")
        self._con.execute(f"CREATE TABLE collisions AS SELECT * FROM read_parquet('{quoted}')")
        self._sql = load_sql("nearest_collision")

    def nearest(
        self,
        claims: pl.DataFrame,
        *,
        max_distance_m: float = MAX_DISTANCE_M,
        max_days: int = MAX_DAYS,
    ) -> pl.DataFrame:
        """One row per claim, in input order. ``found`` is false (other columns null) when no
        collision lies within ``max_distance_m`` metres and ``max_days`` days of the claim."""
        missing = [name for name in REQUIRED_COLUMNS if name not in claims.columns]
        if missing:
            raise ValueError(f"claims are missing columns: {missing}")
        points = claims.select(
            pl.int_range(pl.len(), dtype=pl.Int64).alias("row_no"),
            pl.col("loss_date").cast(pl.Date),
            pl.col("lat").cast(pl.Float64),
            pl.col("lon").cast(pl.Float64),
        )
        self._con.register("claim_points", points.to_arrow())
        try:
            table = self._con.sql(
                self._sql,
                params={
                    "max_m": max_distance_m,
                    "max_days": max_days,
                    "reach": cell_reach(max_distance_m),
                    "cell_deg": CELL_DEG,
                },
            ).to_arrow_table()
        finally:
            self._con.unregister("claim_points")
        result = pl.from_arrow(table)
        if not isinstance(result, pl.DataFrame):
            raise TypeError("DuckDB returned an unexpected result type")
        return result.drop("row_no").cast(RESULT_SCHEMA)  # type: ignore[arg-type]

    def close(self) -> None:
        self._con.close()


def find_nearest_collisions(
    claims: pl.DataFrame, collisions_path: Path | None = None
) -> pl.DataFrame:
    """One-shot convenience wrapper around :class:`CollisionLookup`."""
    lookup = CollisionLookup(collisions_path)
    try:
        return lookup.nearest(claims)
    finally:
        lookup.close()
