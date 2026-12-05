"""Synthetic collisions, casualty shares and a name pool for the simulator tests.

Every day of the loss window holds one attended night time 30 mph crossroads, one attended 20 mph
T junction and a handful of random collisions, so every claim context the simulator needs exists.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import polars as pl

from claimscope.simulate.generate import Simulated, load_inputs, simulate
from claimscope.simulate.geo import FORCE_REGION
from claimscope.simulate.params import FIRST_LOSS_DATE, LAST_LOSS_DATE, SimParams

FORCES = tuple(FORCE_REGION)
ROADS = ("Single carriageway", "Dual carriageway", "Roundabout", "One way street")
JUNCTIONS = ("Not at junction or within 20 metres", "T or staggered junction", "Roundabout")
LIGHTS = ("Daylight", "Darkness - lights lit")
WEATHERS = ("Fine no high winds", "Raining no high winds", "Fog or mist")
SEVERITIES = ("slight", "serious", "fatal")
PER_DAY = 8
SMALL_CLAIMS = 6000


def _row(index: int, day: date, rng: np.random.Generator, kind: int) -> dict[str, object]:
    staged = kind < 2
    return {
        "collision_index": f"S{index:07d}",
        "collision_date": day,
        "hour": 23 if kind == 0 else int(rng.integers(0, 24)),
        "lon": float(rng.uniform(-5.0, 1.5)),
        "lat": float(rng.uniform(50.0, 57.0)),
        "police_force": str(rng.choice(FORCES)),
        "severity": str(rng.choice(SEVERITIES, p=[0.8, 0.17, 0.03])),
        "number_of_vehicles": int(rng.integers(1, 4)),
        "number_of_casualties": int(rng.integers(1, 4)),
        "road_type": str(rng.choice(ROADS)),
        "speed_limit": (30 if kind == 0 else 20) if staged else int(rng.choice([20, 30, 40, 60])),
        "junction_detail": ("Crossroads" if kind == 0 else "T or staggered junction")
        if staged
        else str(rng.choice(JUNCTIONS)),
        "light_conditions": str(rng.choice(LIGHTS)),
        "weather": str(rng.choice(WEATHERS)),
        "police_attended": True if staged else bool(rng.random() < 0.7),
    }


def write_collisions(path: Path, seed: int = 7) -> Path:
    rng = np.random.default_rng(seed)
    rows: list[dict[str, object]] = []
    day = FIRST_LOSS_DATE
    while day <= LAST_LOSS_DATE:
        rows.extend(_row(len(rows) + k, day, rng, k) for k in range(PER_DAY))
        day += timedelta(days=1)
    frame = pl.DataFrame(rows).with_columns(
        pl.col("hour").cast(pl.Int32),
        pl.col("number_of_vehicles").cast(pl.Int32),
        pl.col("number_of_casualties").cast(pl.Int32),
        pl.col("speed_limit").cast(pl.Int32),
    )
    frame.write_parquet(path)
    return path


def write_shares(path: Path) -> Path:
    shares = [0.55, 0.35, 0.07, 0.02, 0.01]
    rows = [{"casualties": k, "vehicles": 1000 * (k + 1), "share": s} for k, s in enumerate(shares)]
    path.write_text(json.dumps(rows), encoding="utf-8")
    return path


def write_name_pool(path: Path) -> Path:
    names = ["Mohammed Ali", "Ahmed Khan", "Ivan Petrov", "Maria Garcia", "John Smith"]
    rows = [
        {"name": name, "dobYear": 1950 + 3 * i, "country": "XX"} for i, name in enumerate(names)
    ]
    path.write_text(json.dumps(rows), encoding="utf-8")
    return path


@dataclass(frozen=True)
class Small:
    simulated: Simulated
    params: SimParams
    collisions: Path
    shares: Path
    name_pool: Path


def run_small(folder: Path, params: SimParams | None = None) -> Small:
    """Simulate a small book against the synthetic collisions."""
    settings = params or SimParams(n_claims=SMALL_CLAIMS)
    collisions = write_collisions(folder / "collisions.parquet")
    shares = write_shares(folder / "shares.json")
    pool = write_name_pool(folder / "pool.json")
    inputs = load_inputs(collisions, shares, pool)
    return Small(simulate(settings, inputs, collisions), settings, collisions, shares, pool)
