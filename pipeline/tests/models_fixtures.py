"""Small synthetic inputs for the model-stage tests: a claims frame with the book's columns, and
a trained miniature bundle. Nothing here reads the simulated book or the web data."""

from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache
from typing import Any

import lightgbm as lgb
import numpy as np
import polars as pl

from claimscope.models.bundle import JsonDict, build_bundle
from claimscope.models.calibration import Calibration, fit_calibration
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.loading import casualty_tail

START = date(2023, 1, 1)
TAIL = casualty_tail(
    [
        {"casualties": 0, "share": 0.80},
        {"casualties": 1, "share": 0.15},
        {"casualties": 2, "share": 0.04},
        {"casualties": 3, "share": 0.01},
    ]
)

SCHEMA: dict[str, Any] = {
    "claim_id": pl.String,
    "split": pl.String,
    "claim_type": pl.String,
    "loss_date": pl.Date,
    "loss_hour": pl.Int32,
    "reported_date": pl.Date,
    "policy_inception_date": pl.Date,
    "amount_claimed": pl.Float64,
    "amount_benchmark": pl.Float64,
    "speed_limit": pl.Int32,
    "junction_detail": pl.String,
    "police_attended_claimed": pl.Boolean,
    "collision_found": pl.Boolean,
    "collision_distance_m": pl.Float64,
    "collision_days_diff": pl.Int32,
    "collision_casualties": pl.Int32,
    "claimant_id": pl.String,
    "claimant_name": pl.String,
    "claimant_dob_year": pl.Int32,
    "claimant_age_band": pl.String,
    "region": pl.String,
    "address_id": pl.String,
    "address_line": pl.String,
    "phone_id": pl.String,
    "email_id": pl.String,
    "bank_id": pl.String,
    "vehicle_id": pl.String,
    "vehicle_reg": pl.String,
    "declared_occupants": pl.Int32,
    "injured_count": pl.Int32,
    "repairer_id": pl.String,
    "repairer_name": pl.String,
    "solicitor_id": pl.String,
    "solicitor_name": pl.String,
    "payee_name": pl.String,
    "narrative": pl.String,
    "truth_is_fraud": pl.Boolean,
    "truth_typology": pl.String,
    "truth_trap": pl.String,
}


def claim(index: int, **overrides: Any) -> dict[str, Any]:
    """One honest, unremarkable claim reported `index` days after START; overrides replace
    any field. Entities are unique to the claim unless an override shares them."""
    reported = START + timedelta(days=index)
    row: dict[str, Any] = {
        "claim_id": f"CLM-{index + 1:06d}",
        "split": "train",
        "claim_type": "own_damage",
        "loss_date": reported - timedelta(days=2),
        "loss_hour": 12,
        "reported_date": reported,
        "policy_inception_date": reported - timedelta(days=400),
        "amount_claimed": 2000.0,
        "amount_benchmark": 2000.0,
        "speed_limit": 40,
        "junction_detail": "Not at junction",
        "police_attended_claimed": False,
        "collision_found": None,
        "collision_distance_m": None,
        "collision_days_diff": None,
        "collision_casualties": None,
        "claimant_id": f"PER-{index:05d}",
        "claimant_name": f"Alex Person{index}",
        "claimant_dob_year": 1980,
        "claimant_age_band": "35-44",
        "region": "London",
        "address_id": f"ADR-{index:05d}",
        "address_line": f"{index} High Street, Leeds",
        "phone_id": f"TEL-{index:05d}",
        "email_id": f"EML-{index:05d}",
        "bank_id": f"ACC-{index:05d}",
        "vehicle_id": f"VEH-{index:05d}",
        "vehicle_reg": f"AB{index % 100:02d} XYZ",
        "declared_occupants": 2,
        "injured_count": 0,
        "repairer_id": None,
        "repairer_name": None,
        "solicitor_id": None,
        "solicitor_name": None,
        "payee_name": f"Alex Person{index}",
        "narrative": f"I was driving home on road number {index} when a van reversed into me.",
        "truth_is_fraud": False,
        "truth_typology": None,
        "truth_trap": None,
    }
    row.update(overrides)
    return row


def claims_frame(rows: list[dict[str, Any]]) -> pl.DataFrame:
    return pl.DataFrame(rows, schema=SCHEMA)


@lru_cache(maxsize=1)
def mini_model() -> tuple[lgb.Booster, Calibration, np.ndarray[Any, Any], np.ndarray[Any, Any]]:
    """A small LightGBM trained on random data with the registry's 45 feature names, its
    calibration, the matrix and the labels. Cached so the suite trains it once."""
    rng = np.random.default_rng(7)
    x = rng.normal(size=(6000, len(FEATURE_NAMES)))
    x[:, 5:10] = np.round(x[:, 5:10])
    score = 1.4 * x[:, 0] - 1.1 * x[:, 3] + 0.8 * (x[:, 7] > 0) + rng.normal(scale=0.7, size=6000)
    y = score > 1.0
    params: dict[str, object] = {
        "objective": "binary",
        "num_leaves": 7,
        "min_data_in_leaf": 30,
        "learning_rate": 0.1,
        "num_threads": 1,
        "deterministic": True,
        "force_row_wise": True,
        "seed": 3,
        "verbosity": -1,
    }
    booster = lgb.train(
        params,
        lgb.Dataset(x[:4000], label=y[:4000].astype(float), feature_name=list(FEATURE_NAMES)),
        60,
    )
    raw = np.asarray(booster.predict(x[4000:], raw_score=True))
    dates = pl.Series("loss_date", [START + timedelta(days=i % 300) for i in range(2000)])
    calibration = fit_calibration(raw, y[4000:], dates)
    return booster, calibration, x, y


def mini_bundle() -> JsonDict:
    booster, calibration, _, _ = mini_model()
    return build_bundle(booster, calibration)
