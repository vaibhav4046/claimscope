"""Features of one claim taken alone, plus two real-world references: the STATS19 casualties-per-car
distribution and the Civil Liability Act whiplash tariff.

Every function returns plain float arrays aligned to the frame's rows. Values that do not apply
use a documented sentinel (-1 or 0) instead of NaN, because the deployed trees are evaluated in
TypeScript with finite numbers only.
"""

from __future__ import annotations

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.simulate.tariff import TARIFF_BANDS

FloatArray = NDArray[np.float64]
Columns = dict[str, FloatArray]

INJURY_TYPE = "third_party_injury"
# Junction layouts where a low-speed shunt is easy to stage and hard to disprove.
STAGED_JUNCTIONS = (
    "T or staggered junction",
    "Crossroads",
    "Roundabout",
    "Mini-roundabout",
)
NIGHT_START_HOUR = 22
NIGHT_END_HOUR = 5
# Every figure of the whiplash tariff (with and without a psychological injury), ascending.
TARIFF_AMOUNTS: FloatArray = np.array(
    sorted(
        {
            float(v)
            for band in TARIFF_BANDS
            for v in (band.whiplash, band.whiplash_with_psychological)
        }
    ),
    dtype=np.float64,
)
NOT_APPLICABLE = -1.0
# "Just above a tariff figure": more than rounding noise above it, at most 6 percent above it.
TARIFF_EDGE_MIN = 0.002
TARIFF_EDGE_MAX = 0.06


def _float(frame: pl.DataFrame, name: str, fill: float = 0.0) -> FloatArray:
    return frame[name].cast(pl.Float64).fill_null(fill).to_numpy()


def _flag(expr: pl.Expr) -> pl.Expr:
    return expr.cast(pl.Float64)


def _days_between(frame: pl.DataFrame, later: str, earlier: str) -> FloatArray:
    days = (pl.col(later) - pl.col(earlier)).dt.total_days().cast(pl.Float64)
    return frame.select(days.alias("v"))["v"].to_numpy()


def timeline_columns(frame: pl.DataFrame) -> Columns:
    return {
        "report_lag_days": _days_between(frame, "reported_date", "loss_date"),
        "policy_age_days": _days_between(frame, "loss_date", "policy_inception_date"),
    }


def tariff_excess(per_person: FloatArray, is_injury: FloatArray) -> FloatArray:
    """How far above the nearest tariff figure at or below it the per-person amount sits, as a
    ratio (0.03 is 3 percent above). -1 for non-injury claims or amounts under the lowest figure."""
    position = np.searchsorted(TARIFF_AMOUNTS, per_person, side="right") - 1
    base = TARIFF_AMOUNTS[np.maximum(position, 0)]
    excess = per_person / base - 1.0
    return np.where((is_injury > 0) & (position >= 0), excess, NOT_APPLICABLE)


def amount_columns(frame: pl.DataFrame, is_injury: FloatArray) -> Columns:
    amount = _float(frame, "amount_claimed")
    benchmark = _float(frame, "amount_benchmark")
    injured = np.maximum(_float(frame, "injured_count"), 1.0)
    ratio = np.where(benchmark > 0, amount / np.where(benchmark > 0, benchmark, 1.0), 1.0)
    return {
        "amount_claimed": amount,
        "amount_over_benchmark": np.round(ratio, 6),
        "tariff_excess_ratio": np.round(tariff_excess(amount / injured, is_injury), 6),
    }


def occupant_columns(frame: pl.DataFrame, tail: FloatArray) -> Columns:
    injured = _float(frame, "injured_count")
    declared = np.maximum(_float(frame, "declared_occupants"), 1.0)
    steps = injured.astype(np.int64)
    inside = steps < len(tail)
    probability = np.where(inside, tail[np.minimum(steps, len(tail) - 1)], tail.min())
    return {
        "injured_count": injured,
        "declared_occupants": declared,
        "injured_per_occupant": np.round(injured / declared, 6),
        "injured_tail_probability": np.round(probability, 8),
    }


def type_columns(frame: pl.DataFrame) -> Columns:
    kinds = frame["claim_type"]
    return {
        "is_injury_claim": (kinds == INJURY_TYPE).cast(pl.Float64).to_numpy(),
        "is_theft": (kinds == "theft").cast(pl.Float64).to_numpy(),
        "is_windscreen": (kinds == "windscreen").cast(pl.Float64).to_numpy(),
        "police_attended_claimed": frame["police_attended_claimed"].cast(pl.Float64).to_numpy(),
    }


def collision_columns(frame: pl.DataFrame, is_injury: FloatArray) -> tuple[Columns, Columns]:
    """The STATS19 lookup only means something for an injury claim that says police attended,
    because STATS19 holds injury collisions only. Elsewhere the lookup fields are neutral."""
    police = frame["police_attended_claimed"].cast(pl.Float64).to_numpy() > 0
    applies = (is_injury > 0) & police
    found = frame["collision_found"].fill_null(False).to_numpy() & applies
    injured = _float(frame, "injured_count")
    record = _float(frame, "collision_casualties")
    features = {
        "collision_distance_m": np.where(
            found, np.round(_float(frame, "collision_distance_m"), 1), NOT_APPLICABLE
        ),
        "collision_casualty_gap": np.where(found, injured - record, 0.0),
    }
    aux = {
        "lookup_applies": applies.astype(np.float64),
        "collision_found": found.astype(np.float64),
        "collision_days_diff": np.where(
            found, _float(frame, "collision_days_diff"), NOT_APPLICABLE
        ),
        "collision_record_casualties": np.where(found, record, NOT_APPLICABLE),
    }
    return features, aux


def scene_columns(frame: pl.DataFrame) -> tuple[Columns, Columns]:
    hour = _float(frame, "loss_hour")
    night = (hour >= NIGHT_START_HOUR) | (hour < NIGHT_END_HOUR)
    junction = frame["junction_detail"].is_in(STAGED_JUNCTIONS).cast(pl.Float64).to_numpy()
    features = {"speed_limit": _float(frame, "speed_limit"), "junction_staged_type": junction}
    return features, {"loss_hour": hour, "night_loss": night.astype(np.float64)}


def data_quality_columns(frame: pl.DataFrame) -> Columns:
    missing = sum(
        (
            _flag(pl.col(name).is_null())
            for name in ("phone_id", "email_id", "bank_id", "claimant_dob_year")
        ),
        start=pl.lit(0.0),
    )
    payee_same = pl.col("payee_name").str.to_lowercase().str.strip_chars() == (
        pl.col("claimant_name").str.to_lowercase().str.strip_chars()
    )
    columns = frame.select(missing.alias("missing"), _flag(payee_same).alias("same"))
    return {
        "missing_contact_fields": columns["missing"].to_numpy(),
        "payee_is_claimant": columns["same"].to_numpy(),
    }


def claim_columns(frame: pl.DataFrame, tail: FloatArray) -> tuple[Columns, Columns]:
    """Claim-level features and the auxiliary values scenarios need for their evidence."""
    types = type_columns(frame)
    collision, collision_aux = collision_columns(frame, types["is_injury_claim"])
    scene, scene_aux = scene_columns(frame)
    features: Columns = {
        **timeline_columns(frame),
        **amount_columns(frame, types["is_injury_claim"]),
        **occupant_columns(frame, tail),
        **types,
        **collision,
        **scene,
        **data_quality_columns(frame),
    }
    return features, {**collision_aux, **scene_aux}
