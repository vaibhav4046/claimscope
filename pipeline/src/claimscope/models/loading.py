"""Read the simulated claims book and put it in the order every as-of feature relies on."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.constants import CASUALTIES_PER_CAR_PATH, CLAIMS_PATH

FloatArray = NDArray[np.float64]

REQUIRED_COLUMNS: tuple[str, ...] = (
    "claim_id",
    "split",
    "claim_type",
    "loss_date",
    "loss_hour",
    "reported_date",
    "policy_inception_date",
    "amount_claimed",
    "amount_benchmark",
    "speed_limit",
    "junction_detail",
    "police_attended_claimed",
    "collision_found",
    "collision_distance_m",
    "collision_days_diff",
    "collision_casualties",
    "claimant_id",
    "claimant_name",
    "claimant_dob_year",
    "address_id",
    "phone_id",
    "email_id",
    "bank_id",
    "vehicle_id",
    "declared_occupants",
    "injured_count",
    "repairer_id",
    "solicitor_id",
    "payee_name",
    "narrative",
)

# Tail probabilities never go below this, so a count beyond the STATS19 table stays finite.
MIN_TAIL_PROBABILITY = 1e-6


def check_columns(frame: pl.DataFrame) -> None:
    """Fail fast and name every missing column rather than failing deep inside a feature."""
    missing = [name for name in REQUIRED_COLUMNS if name not in frame.columns]
    if missing:
        raise ValueError(f"claims frame is missing columns: {missing}")
    if frame["claim_id"].n_unique() != frame.height:
        raise ValueError("claim_id must be unique")


def as_of_order(frame: pl.DataFrame) -> pl.DataFrame:
    """Sort by report date, ties by claim id. A claim's earlier claims are the rows above it."""
    check_columns(frame)
    return frame.sort(["reported_date", "claim_id"])


def load_claims(path: Path = CLAIMS_PATH) -> pl.DataFrame:
    """The claims table in as-of order."""
    return as_of_order(pl.read_parquet(path))


def casualty_tail(rows: list[dict[str, float]]) -> FloatArray:
    """tail[k] is the share of real STATS19 car-type vehicles with k or more casualties."""
    if not rows:
        raise ValueError("casualties-per-car table is empty")
    ordered = sorted(rows, key=lambda row: row["casualties"])
    shares = np.array([row["share"] for row in ordered], dtype=np.float64)
    if [int(row["casualties"]) for row in ordered] != list(range(len(ordered))):
        raise ValueError("casualties-per-car table must cover 0..n without gaps")
    tail = np.cumsum(shares[::-1])[::-1] / shares.sum()
    return np.maximum(tail, MIN_TAIL_PROBABILITY)


def load_casualty_tail(path: Path = CASUALTIES_PER_CAR_PATH) -> FloatArray:
    return casualty_tail(json.loads(path.read_text(encoding="utf-8")))
