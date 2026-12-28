"""Leakage checks on the split both models share.

`passed` checks must hold or the comparison is not valid. `findings` are facts about the
simulated book that make the scores optimistic without being a direct leak.
"""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import polars as pl
from numpy.typing import NDArray

BoolArray = NDArray[np.bool_]

SPLIT_ORDER = ("train", "valid", "test")
LINK_COLUMNS = ("phone_id", "email_id", "bank_id", "vehicle_id", "address_id")


def linked_to_train_fraud(frame: pl.DataFrame) -> BoolArray:
    """Claims outside train that share a contact, account, vehicle or address with a train fraud
    claim."""
    train_fraud = frame.filter((pl.col("split") == "train") & pl.col("truth_is_fraud"))
    linked = np.zeros(frame.height, dtype=bool)
    for column in LINK_COLUMNS:
        known = train_fraud[column].drop_nulls().unique()
        linked |= frame[column].is_in(known.implode()).fill_null(False).to_numpy()
    return np.asarray(linked & (frame["split"] != "train").to_numpy(), dtype=bool)


def hard_checks(
    frame: pl.DataFrame,
    feature_names: Sequence[str],
    *,
    fit_rows: NDArray[np.intp] | None = None,
) -> dict[str, bool]:
    """`fit_rows` are the rows that trained, stopped or calibrated a model."""
    bounds = {name: frame.filter(pl.col("split") == name)["loss_date"] for name in SPLIT_ORDER}
    ordered = all(
        len(bounds[a]) > 0 and len(bounds[b]) > 0 and bounds[a].max() < bounds[b].min()  # type: ignore[operator]
        for a, b in (("train", "valid"), ("valid", "test"))
    )
    checks = {
        "noTruthColumnIsAFeature": not any(name.startswith("truth") for name in feature_names),
        "splitsAreOrderedByLossDate": ordered,
        "everyClaimIsInExactlyOneSplit": frame["claim_id"].n_unique() == frame.height
        and bool(frame["split"].is_in(list(SPLIT_ORDER)).all()),
    }
    if fit_rows is not None:
        test_start = bounds["test"].min()
        reported = frame["reported_date"].gather(fit_rows.tolist())
        checks["noFitClaimReportedInTheTestPeriod"] = bool((reported < test_start).all())
    return checks


def findings(frame: pl.DataFrame) -> dict[str, float]:
    test = (frame["split"] == "test").to_numpy()
    fraud = frame["truth_is_fraud"].to_numpy()
    linked = linked_to_train_fraud(frame)

    def share(member: BoolArray) -> float:
        return round(float(linked[member].mean()), 6) if member.any() else 0.0

    rings = (
        frame.drop_nulls("truth_ring_id")
        .group_by("truth_ring_id")
        .agg(pl.col("split").n_unique().alias("splits"))
    )
    narratives = {
        name: set(frame.filter(pl.col("split") == name)["narrative"].drop_nulls().to_list())
        for name in ("train", "test")
    }
    test_start = frame.filter(pl.col("split") == "test")["loss_date"].min()
    late_reports = frame.filter(
        (pl.col("split") == "valid") & (pl.col("reported_date") >= pl.lit(test_start))
    ).height
    return {
        "testFraudSharingAnEntityWithTrainFraud": share(test & fraud),
        "testHonestSharingAnEntityWithTrainFraud": share(test & ~fraud),
        "ringsInMoreThanOneSplit": float(rings.filter(pl.col("splits") > 1).height),
        "rings": float(rings.height),
        "identicalNarrativesInTrainAndTest": float(len(narratives["train"] & narratives["test"])),
        "validClaimsReportedAfterTestStarts": float(late_reports),
    }
