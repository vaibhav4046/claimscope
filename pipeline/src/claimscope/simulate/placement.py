"""Where and when every claim happens, verified against the real collision lookup.

Placement draws loss dates, borrows a real collision as each claim's context, moves ring members
to their staged junction, then checks the result against the same bulk lookup the detectors use:
honest claims that say police attended must be found, claims that falsely say so must not be,
and so must the few honest claims whose attendance was misremembered or never recorded.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.context import (
    CollisionPool,
    FloatArray,
    match_contexts,
    place_claims,
    relocate,
)
from claimscope.simulate.groups import Groups, build_groups, place_rings
from claimscope.simulate.params import SimParams
from claimscope.simulate.plan import (
    CLAIMED_REAL,
    NO_RECORD,
    IntArray,
    Plan,
    build_plan,
    split_of,
    stream,
    to_days,
)
from claimscope.stats19.lookup import CollisionLookup

BoolArray = NDArray[np.bool_]
LAST_DAY = to_days(prm.LAST_LOSS_DATE)
RING_NUDGE_DAYS = 4


@dataclass(frozen=True)
class Placed:
    plan: Plan
    rows: IntArray
    lon: FloatArray
    lat: FloatArray
    groups: Groups
    region: IntArray


def refresh_plan(plan: Plan, days: IntArray) -> Plan:
    """The plan with loss days replaced and the split and drift flag recomputed from them."""
    drifted = days >= to_days(prm.DRIFT_START)
    return replace(plan, days=days, split=split_of(days), drifted=drifted)


def place(params: SimParams, pool: CollisionPool) -> Placed:
    """Plan the book and give every claim a date, a real collision context and coordinates."""
    plan = build_plan(params.seed, params.n_claims, params.fraud_rate, params.trap_scale, pool.days)
    rng = stream(params.seed, "placement")
    rows = match_contexts(rng, pool, plan.days, plan.attendance, plan.odd_traits)
    lon, lat = place_claims(rng, pool, rows, plan.attendance)
    groups = build_groups(rng, plan, pool.region[rows])
    days, rows, lon, lat = place_rings(
        rng, pool, groups, days=plan.days, rows=rows, lon=lon, lat=lat
    )
    days = np.minimum(days, LAST_DAY)
    return Placed(refresh_plan(plan, days), rows, lon, lat, groups, pool.region[rows])


def lookup_input(days: IntArray, lon: FloatArray, lat: FloatArray) -> pl.DataFrame:
    return pl.DataFrame(
        {
            "loss_date": pl.Series(days.astype(np.int32)).cast(pl.Date),
            "lat": lat,
            "lon": lon,
        }
    )


def _nudge_rings(days: IntArray, redo: BoolArray, ring: IntArray) -> IntArray:
    """Ring members cannot move, so a coincidental match is escaped by shifting the day."""
    shifted = days.copy()
    members = redo & (ring >= 0)
    forward = np.minimum(days + RING_NUDGE_DAYS, LAST_DAY)
    shifted[members] = np.where(forward == days, days - RING_NUDGE_DAYS, forward)[members]
    return shifted


def verify_lookup(
    params: SimParams, pool: CollisionPool, placed: Placed, lookup: CollisionLookup
) -> tuple[Placed, pl.DataFrame]:
    """Resample claims that say police attended without a collision on record (fabricated or
    unrecorded) until none is found, and return the final lookup result for every claim."""
    rng = stream(params.seed, "verify")
    state = placed
    for _ in range(prm.MISMATCH_RETRIES):
        plan = state.plan
        result = lookup.nearest(lookup_input(plan.days, state.lon, state.lat))
        found = result["found"].to_numpy()
        redo = found & np.isin(plan.attendance, NO_RECORD)
        if not redo.any():
            return _checked(state, found), result
        movable = redo & (state.groups.ring < 0)
        rows, lon, lat = relocate(
            rng, pool, plan.days, state.rows, lon=state.lon, lat=state.lat, redo=movable
        )
        days = _nudge_rings(plan.days, redo, state.groups.ring)
        state = replace(
            state,
            plan=refresh_plan(plan, days),
            rows=rows,
            lon=lon,
            lat=lat,
            region=pool.region[rows],
        )
    raise RuntimeError(
        f"claims that falsely cite police attendance still match after "
        f"{prm.MISMATCH_RETRIES} resamples"
    )


def _checked(state: Placed, found: BoolArray) -> Placed:
    missing = (state.plan.attendance == CLAIMED_REAL) & ~found
    if missing.any():
        count = int(missing.sum())
        raise RuntimeError(f"{count} honest attended claims have no recorded collision")
    return state
