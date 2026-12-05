"""Invariants the finished claims table must hold. Returns every problem found, never raises."""

from __future__ import annotations

from datetime import date

import polars as pl

from claimscope.simulate import params as prm
from claimscope.simulate.params import SimParams

DASHES = (chr(0x2014), chr(0x2013))
INJURY_TYPE = "third_party_injury"
FULL_POSTCODE = r"\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b"


def check_counts(frame: pl.DataFrame, params: SimParams) -> list[str]:
    problems: list[str] = []
    if frame.height != params.n_claims:
        problems.append(f"{frame.height} rows, expected {params.n_claims}")
    if frame["claim_id"].n_unique() != frame.height:
        problems.append("claim_id is not unique")
    expected = round(params.n_claims * params.fraud_rate)
    actual = int(frame["truth_is_fraud"].sum())
    if actual != expected:
        problems.append(f"{actual} fraud claims, expected {expected}")
    missing = set(prm.TYPOLOGIES) - set(frame["truth_typology"].drop_nulls())
    missing |= set(prm.TRAPS) - set(frame["truth_trap"].drop_nulls())
    if missing:
        problems.append(f"missing typologies or cohorts: {sorted(missing)}")
    return problems


def check_dates(frame: pl.DataFrame) -> list[str]:
    problems: list[str] = []
    low, high = frame["loss_date"].min(), frame["loss_date"].max()
    if not isinstance(low, date) or not isinstance(high, date):
        return ["loss_date is empty"]
    if low < prm.FIRST_LOSS_DATE or high > prm.LAST_LOSS_DATE:
        problems.append(f"loss dates {low} to {high} are outside the window")
    late = frame.filter(pl.col("reported_date") < pl.col("loss_date")).height
    early = frame.filter(pl.col("policy_inception_date") >= pl.col("loss_date")).height
    if late or early:
        problems.append(f"{late} claims reported before the loss, {early} policies start after it")
    bad = frame.filter(
        pl.col("split")
        != pl.when(pl.col("loss_date") <= prm.TRAIN_END)
        .then(pl.lit("train"))
        .when(pl.col("loss_date") <= prm.VALID_END)
        .then(pl.lit("valid"))
        .otherwise(pl.lit("test"))
    ).height
    return problems + ([f"{bad} claims sit in the wrong split"] if bad else [])


def unrecorded_attendance(frame: pl.DataFrame) -> pl.DataFrame:
    """Honest injury claims that say police attended although STATS19 holds no collision."""
    return frame.filter(
        pl.col("police_attended_claimed")
        & ~pl.col("truth_is_fraud")
        & (pl.col("claim_type") == INJURY_TYPE)
        & ~pl.col("collision_found")
    )


def check_lookup(frame: pl.DataFrame) -> list[str]:
    """Honest attended claims are found, fabricated attendance is not, and the honest claims
    with no record are all honest_but_odd injury claims and a bounded share of their kind."""
    problems: list[str] = []
    honest = frame.filter(pl.col("police_attended_claimed") & ~pl.col("truth_is_fraud"))
    fake = frame.filter(pl.col("truth_typology") == prm.LOCATION_MISMATCH)
    unrecorded = unrecorded_attendance(frame)
    odd = unrecorded.filter(pl.col("truth_trap") == "honest_but_odd").height
    lost = honest.filter(~pl.col("collision_found")).height - odd
    found = fake.filter(pl.col("collision_found")).height
    if lost:
        problems.append(f"{lost} honest attended claims have no recorded collision")
    if found:
        problems.append(f"{found} location_mismatch claims are found by the lookup")
    injury = honest.filter(pl.col("claim_type") == INJURY_TYPE).height
    low, high = prm.UNRECORDED_SHARE_RANGE
    if injury and not low <= unrecorded.height / injury <= high:
        problems.append(
            f"{unrecorded.height} of {injury} honest attended injury claims have no record, "
            f"outside {low:.1%} to {high:.1%}"
        )
    return problems


def check_text(frame: pl.DataFrame) -> list[str]:
    problems: list[str] = []
    for column in ("narrative", "documents_json"):
        text = frame[column]
        if any(text.str.contains(dash, literal=True).any() for dash in DASHES):
            problems.append(f"{column} contains a dash character")
        if text.str.contains(FULL_POSTCODE).any():
            problems.append(f"{column} contains a full postcode")
    return problems


def validate_claims(frame: pl.DataFrame, params: SimParams) -> list[str]:
    """All problems found, empty when the table is sound."""
    return (
        check_counts(frame, params) + check_dates(frame) + check_lookup(frame) + check_text(frame)
    )
