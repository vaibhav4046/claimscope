"""Group structure of the book: fraud rings, identity clusters and honest households.

Groups are sets of claim indices. Rings are cut from claims in date order so members fall close
together in time; identity clusters and households are cut within a region so shared addresses
stay plausible.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.context import CollisionPool, FloatArray, offset
from claimscope.simulate.plan import RING_CODE, IntArray, Plan

BoolArray = NDArray[np.bool_]
IDENTITY_CODE = prm.TYPOLOGIES.index("identity_inconsistency")
HOUSEHOLD_TRAP = prm.TRAPS.index("guilt_by_association")


@dataclass(frozen=True)
class Groups:
    """Group id per claim (-1 when the claim is in no group of that kind)."""

    ring: IntArray
    identity: IntArray
    household: IntArray
    ring_weak: BoolArray
    n_rings: int


def chunk_sizes(rng: np.random.Generator, total: int, low: int, high: int) -> list[int]:
    """Split ``total`` into group sizes within [low, high] (one small group if total < low)."""
    sizes: list[int] = []
    remaining = total
    while remaining > 0:
        if remaining <= high:
            sizes.append(remaining)
            break
        size = int(rng.integers(low, high + 1))
        if remaining - size < low:
            size = remaining - low
        sizes.append(size)
        remaining -= size
    return sizes


def _label(n: int, chunks: list[IntArray]) -> IntArray:
    labels = np.full(n, -1, dtype=np.int64)
    for group, members in enumerate(chunks):
        labels[members] = group
    return labels


def _chunks(
    rng: np.random.Generator, ordered: IntArray, size_range: tuple[int, int]
) -> list[IntArray]:
    sizes = chunk_sizes(rng, len(ordered), *size_range)
    cuts = np.cumsum(sizes)[:-1]
    return list(np.split(ordered, cuts))


def keyed_chunks(
    rng: np.random.Generator, members: IntArray, keys: IntArray, size_range: tuple[int, int]
) -> list[IntArray]:
    """Shuffle members within each key and cut each key's members into groups."""
    out: list[IntArray] = []
    for key in np.unique(keys[members]):
        part = rng.permutation(members[keys[members] == key])
        out.extend(_chunks(rng, part, size_range))
    return out


def build_groups(rng: np.random.Generator, plan: Plan, region: IntArray) -> Groups:
    n = len(plan.days)
    rings = np.flatnonzero(plan.typology == RING_CODE)
    by_date = rings[np.argsort(plan.days[rings], kind="stable")]
    ring_chunks = _chunks(rng, by_date, prm.RING_SIZE_RANGE) if len(by_date) else []
    identity = np.flatnonzero(plan.typology == IDENTITY_CODE)
    household = np.flatnonzero(plan.trap == HOUSEHOLD_TRAP)
    split_region = plan.split.astype(np.int64) * 100 + region
    weak_by_ring = rng.random(len(ring_chunks)) < prm.RING_WEAK_ONLY_SHARE
    ring_weak = np.zeros(n, dtype=bool)
    for chunk, weak in zip(ring_chunks, weak_by_ring, strict=True):
        ring_weak[chunk] = weak
    return Groups(
        ring=_label(n, ring_chunks),
        identity=_label(n, keyed_chunks(rng, identity, region, prm.IDENTITY_SIZE_RANGE)),
        household=_label(n, keyed_chunks(rng, household, split_region, prm.HOUSEHOLD_SIZE_RANGE)),
        ring_weak=ring_weak,
        n_rings=len(ring_chunks),
    )


def place_rings(
    rng: np.random.Generator,
    pool: CollisionPool,
    groups: Groups,
    *,
    days: IntArray,
    rows: IntArray,
    lon: FloatArray,
    lat: FloatArray,
) -> tuple[IntArray, IntArray, FloatArray, FloatArray]:
    """Move every ring member to its ring's staged junction, close to the ring's first date.

    Each ring gets one real low-speed junction as context (night-time for 40 percent of rings)
    and its members' loss days are the ring date plus 0 to 2 days."""
    members = np.flatnonzero(groups.ring >= 0)
    if len(members) == 0:
        return days, rows, lon, lat
    ring_of = groups.ring[members]
    night = rng.random(groups.n_rings) < prm.RING_NIGHT_SHARE
    ring_rows = np.where(
        night,
        rng.choice(pool.staged_night, size=groups.n_rings),
        rng.choice(pool.staged, size=groups.n_rings),
    )
    first_day = np.full(groups.n_rings, np.iinfo(np.int64).max, dtype=np.int64)
    np.minimum.at(first_day, ring_of, days[members])
    shifts = rng.choice(
        len(prm.RING_DAY_OFFSET_PROBS), size=len(members), p=prm.RING_DAY_OFFSET_PROBS
    )
    new_days, new_rows = days.copy(), rows.copy()
    new_days[members] = first_day[ring_of] + shifts
    new_rows[members] = ring_rows[ring_of]
    base_lon = pool.frame["lon"].to_numpy()[new_rows[members]]
    base_lat = pool.frame["lat"].to_numpy()[new_rows[members]]
    near = prm.RING_JITTER_M * np.sqrt(rng.random(len(members)))
    moved_lon, moved_lat = offset(rng, base_lon, base_lat, near)
    new_lon, new_lat = lon.copy(), lat.copy()
    new_lon[members], new_lat[members] = moved_lon, moved_lat
    return new_days, new_rows, new_lon, new_lat
