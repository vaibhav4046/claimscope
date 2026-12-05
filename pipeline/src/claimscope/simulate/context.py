"""Claim context sampled jointly from real STATS19 collisions.

Every claim borrows road type, speed limit, junction, light, weather, force and hour from one real
collision recorded on the claim's loss date. Honest claims that say police attended sit within
150 m of that collision, so the spatial lookup finds them. Everything else is displaced by
1.5 to 6 km, so a record exists only by coincidence.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.geo import FORCE_REGION, REGIONS
from claimscope.simulate.plan import (
    CLAIMED_REAL,
    ODD_NIGHT_LOW_SPEED,
    IntArray,
)
from claimscope.stats19.lookup import METRES_PER_DEGREE

FloatArray = NDArray[np.float64]
CONTEXT_COLUMNS = (
    "collision_index",
    "collision_date",
    "hour",
    "lon",
    "lat",
    "police_force",
    "severity",
    "number_of_vehicles",
    "number_of_casualties",
    "road_type",
    "speed_limit",
    "junction_detail",
    "light_conditions",
    "weather",
    "police_attended",
)


@dataclass(frozen=True)
class CollisionPool:
    """Real collisions inside the loss-date window, with index sets for special contexts."""

    frame: pl.DataFrame
    days: IntArray
    region: IntArray
    attended: IntArray
    night_low: IntArray
    staged: IntArray
    staged_night: IntArray


def load_pool(path: Path) -> CollisionPool:
    if not path.exists():
        raise FileNotFoundError(f"{path} is missing, run python -m claimscope.stats19 first")
    frame = (
        pl.read_parquet(path, columns=list(CONTEXT_COLUMNS))
        .filter(
            pl.col("collision_date").is_between(prm.FIRST_LOSS_DATE, prm.LAST_LOSS_DATE)
            & pl.col("lon").is_not_null()
            & pl.col("hour").is_not_null()
            & pl.col("police_force").is_in(list(FORCE_REGION))
        )
        .sort("collision_index")
    )
    if frame.height == 0:
        raise ValueError("no collisions inside the loss-date window")
    days = frame["collision_date"].cast(pl.Int32).to_numpy().astype(np.int64)
    hour = frame["hour"].to_numpy()
    speed = frame["speed_limit"].fill_null(99).to_numpy()
    night = np.isin(hour, prm.NIGHT_HOURS)
    attended = frame["police_attended"].to_numpy()
    junction = frame["junction_detail"].is_in(list(prm.STAGED_JUNCTIONS)).to_numpy()
    staged = junction & np.isin(speed, prm.STAGED_SPEED_LIMITS)
    region_of = {name: index for index, name in enumerate(REGIONS)}
    region = np.array(
        [region_of[FORCE_REGION[force]] for force in frame["police_force"].to_list()],
        dtype=np.int64,
    )
    return CollisionPool(
        frame=frame,
        days=days,
        region=region,
        attended=np.flatnonzero(attended),
        night_low=np.flatnonzero(attended & night & (speed <= 30)),
        staged=np.flatnonzero(staged),
        staged_night=np.flatnonzero(staged & night),
    )


def pick_by_date(rng: np.random.Generator, pool_days: IntArray, claim_days: IntArray) -> IntArray:
    """For each claim, a pool row recorded on the same day, distinct while the day has enough
    rows. Returns -1 where the pool holds nothing for that day."""
    order = np.lexsort((rng.random(len(pool_days)), pool_days))
    sorted_pool = pool_days[order]
    start = np.searchsorted(sorted_pool, claim_days, side="left")
    count = np.searchsorted(sorted_pool, claim_days, side="right") - start
    claim_order = np.lexsort((rng.random(len(claim_days)), claim_days))
    sorted_claims = claim_days[claim_order]
    first = np.searchsorted(sorted_claims, sorted_claims, side="left")
    rank = np.empty(len(claim_days), dtype=np.int64)
    rank[claim_order] = np.arange(len(claim_days)) - first
    chosen = order[np.minimum(start + rank % np.maximum(count, 1), len(order) - 1)]
    return np.where(count > 0, chosen, -1)


def _from_subpool(
    rng: np.random.Generator, pool: CollisionPool, subset: IntArray, days: IntArray
) -> IntArray:
    if len(subset) == 0:
        return np.full(len(days), -1, dtype=np.int64)
    picked = pick_by_date(rng, pool.days[subset], days)
    return np.where(picked >= 0, subset[np.maximum(picked, 0)], -1)


def match_contexts(
    rng: np.random.Generator,
    pool: CollisionPool,
    days: IntArray,
    attendance: NDArray[np.int8],
    odd_traits: NDArray[np.int8],
) -> IntArray:
    """Pool row for every claim: an attended collision on the loss date when the claim is backed
    by a real one (a night-time low-speed one for the odd-but-innocent cohort), else any."""
    backed = attendance == CLAIMED_REAL
    night = backed & ((odd_traits & ODD_NIGHT_LOW_SPEED) > 0)
    rows = np.full(len(days), -1, dtype=np.int64)
    everything = np.arange(pool.frame.height)
    for members, subset in (
        (~backed, everything),
        (backed & ~night, pool.attended),
        (night, pool.night_low),
    ):
        index = np.flatnonzero(members)
        rows[index] = _from_subpool(rng, pool, subset, days[index])
    fallback = np.flatnonzero(night & (rows < 0))
    rows[fallback] = _from_subpool(rng, pool, pool.attended, days[fallback])
    if np.any(rows < 0):
        bad = int(days[np.flatnonzero(rows < 0)[0]])
        raise ValueError(f"no attended collision on day {bad} (days since 1970-01-01)")
    return rows


def offset(
    rng: np.random.Generator, lon: FloatArray, lat: FloatArray, distance_m: FloatArray
) -> tuple[FloatArray, FloatArray]:
    """Move each point by distance_m metres in a random direction."""
    bearing = rng.random(len(lon)) * 2.0 * math.pi
    dlat = distance_m * np.cos(bearing) / METRES_PER_DEGREE
    dlon = distance_m * np.sin(bearing) / (METRES_PER_DEGREE * np.cos(np.radians(lat)))
    return lon + dlon, lat + dlat


def place_claims(
    rng: np.random.Generator,
    pool: CollisionPool,
    rows: IntArray,
    attendance: NDArray[np.int8],
) -> tuple[FloatArray, FloatArray]:
    """Claim coordinates: within 145 m of the collision when backed by it, else 1.5 to 6 km away."""
    lon = pool.frame["lon"].to_numpy()[rows]
    lat = pool.frame["lat"].to_numpy()[rows]
    backed = attendance == CLAIMED_REAL
    spread = rng.random(len(rows))
    distance = np.where(
        backed,
        prm.HONEST_JITTER_MAX_M * np.sqrt(spread),
        prm.DISPLACE_MIN_M + (prm.DISPLACE_MAX_M - prm.DISPLACE_MIN_M) * spread,
    )
    return offset(rng, lon, lat, distance)


def relocate(
    rng: np.random.Generator,
    pool: CollisionPool,
    days: IntArray,
    rows: IntArray,
    *,
    lon: FloatArray,
    lat: FloatArray,
    redo: NDArray[np.bool_],
) -> tuple[IntArray, FloatArray, FloatArray]:
    """Draw a fresh displaced location for the claims in ``redo`` (used when a claim that must
    have no recorded collision turns out to sit near one)."""
    index = np.flatnonzero(redo)
    new_rows = rows.copy()
    new_rows[index] = _from_subpool(rng, pool, np.arange(pool.frame.height), days[index])
    spread = rng.random(len(index))
    distance = prm.DISPLACE_MIN_M + (prm.DISPLACE_MAX_M - prm.DISPLACE_MIN_M) * spread
    base_lon = pool.frame["lon"].to_numpy()[new_rows[index]]
    base_lat = pool.frame["lat"].to_numpy()[new_rows[index]]
    moved_lon, moved_lat = offset(rng, base_lon, base_lat, distance)
    new_lon, new_lat = lon.copy(), lat.copy()
    new_lon[index], new_lat[index] = moved_lon, moved_lat
    return new_rows, new_lon, new_lat
