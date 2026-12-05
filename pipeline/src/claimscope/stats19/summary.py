"""Aggregate cleaned STATS19 tables into web/data/stats19_summary.json.

The models mirror ``Stats19Summary`` in web/lib/contracts/metrics.ts. Attributes are snake_case
and serialise to the camelCase names of the contract through aliases.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import duckdb
from pydantic import BaseModel, ConfigDict, Field

from claimscope.manifest import utc_now_iso
from claimscope.paths import WEB_DATA_DIR
from claimscope.stats19.build import CarCasualtyShare, casualties_per_car, query

MAX_HEXES = 6000
HEX_START_SIZE = 0.03
HEX_GROWTH = 1.08
HEX_MAX_ATTEMPTS = 60
HEX_REF_LON = -2.0
HEX_REF_LAT = 54.5
TOP_FORCES = 10
SUMMARY_FILE = "stats19_summary.json"


class _Model(BaseModel):
    model_config = ConfigDict(populate_by_name=True, frozen=True)


class Totals(_Model):
    collisions: int
    vehicles: int
    casualties: int


class SeverityYear(_Model):
    year: int
    fatal: int
    serious: int
    slight: int


class SpeedSeverity(_Model):
    speed_limit: int = Field(alias="speedLimit")
    collisions: int
    killed_or_serious_share: float = Field(alias="killedOrSeriousShare", ge=0, le=1)


class Hex(_Model):
    lon: float
    lat: float
    count: int


class ForceCount(_Model):
    force: str
    collisions: int


class Stats19Summary(_Model):
    generated_at: str = Field(alias="generatedAt")
    years: list[int]
    totals: Totals
    by_severity_year: list[SeverityYear] = Field(alias="bySeverityYear")
    hour_by_dow: list[list[int]] = Field(alias="hourByDow")
    severity_by_speed_limit: list[SpeedSeverity] = Field(alias="severityBySpeedLimit")
    casualties_per_car: list[CarCasualtyShare] = Field(alias="casualtiesPerCar")
    hexes: list[Hex]
    top_forces: list[ForceCount] = Field(alias="topForces")


def bin_hexes(con: duckdb.DuckDBPyConnection, max_cells: int = MAX_HEXES) -> list[Hex]:
    """Hexagon counts over lon/lat, with the finest cell size that keeps cells under the cap."""
    lon_scale = math.cos(math.radians(HEX_REF_LAT))
    size = HEX_START_SIZE
    for _ in range(HEX_MAX_ATTEMPTS):
        rows = query(con, "hexes", {"size": size, "ref_lon": HEX_REF_LON, "lon_scale": lon_scale})
        if len(rows) <= max_cells:
            return [Hex(lon=lon, lat=lat, count=count) for lon, lat, count in rows]
        size *= HEX_GROWTH
    raise RuntimeError(f"could not bin collisions into {max_cells} hexagons")


def _hour_grid(con: duckdb.DuckDBPyConnection) -> list[list[int]]:
    counts = [count for _dow, _hour, count in query(con, "hour_by_dow")]
    return [counts[day * 24 : (day + 1) * 24] for day in range(7)]


def build_summary(con: duckdb.DuckDBPyConnection) -> Stats19Summary:
    """Run every summary query against the collisions, vehicles and casualties tables."""
    collisions, vehicles, casualties = query(con, "totals")[0]
    by_year = [
        SeverityYear(year=y, fatal=f, serious=s, slight=sl)
        for y, f, s, sl in query(con, "severity_by_year")
    ]
    speed = [
        SpeedSeverity(speedLimit=limit, collisions=n, killedOrSeriousShare=share)
        for limit, n, share in query(con, "severity_by_speed_limit")
    ]
    forces = [
        ForceCount(force=f, collisions=n) for f, n in query(con, "top_forces", {"top": TOP_FORCES})
    ]
    return Stats19Summary(
        generatedAt=utc_now_iso(),
        years=[row.year for row in by_year],
        totals=Totals(collisions=collisions, vehicles=vehicles, casualties=casualties),
        bySeverityYear=by_year,
        hourByDow=_hour_grid(con),
        severityBySpeedLimit=speed,
        casualtiesPerCar=casualties_per_car(con),
        hexes=bin_hexes(con),
        topForces=forces,
    )


def write_summary(summary: Stats19Summary, destination: Path | None = None) -> Path:
    """Write compact JSON with the contract's camelCase names."""
    target = destination or WEB_DATA_DIR / SUMMARY_FILE
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = summary.model_dump(by_alias=True, mode="json")
    target.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8")
    return target
