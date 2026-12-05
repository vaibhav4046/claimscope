"""The model's 45 input features: registry, descriptions, and the table builder.

Nothing here reads a truth_* column. Region, claimant age band and birth year are not features:
they exist only for the fairness audit. Graph and count features are as-of (see features_graph).
The last 14 features are the 13 scenario flags and their count, so the deployed trees can use
them even though the TypeScript side can compute nothing else.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.features_claim import claim_columns
from claimscope.models.features_graph import graph_columns
from claimscope.models.loading import FloatArray, as_of_order
from claimscope.models.scenarios import (
    COUNT_FEATURE,
    FLAG_FEATURES,
    SCENARIO_CODES,
    ScenarioResult,
    evaluate_scenarios,
    scenario_columns,
)
from claimscope.models.shingle import minhash_signatures

MAX_FEATURES = 45


@dataclass(frozen=True)
class FeatureDef:
    name: str
    kind: str
    description: str


CLAIM_FEATURES: tuple[FeatureDef, ...] = (
    FeatureDef("report_lag_days", "count", "Days from the loss to the date the claim was reported"),
    FeatureDef("policy_age_days", "count", "Days from policy inception to the loss"),
    FeatureDef("amount_claimed", "numeric", "Amount claimed in GBP"),
    FeatureDef(
        "amount_over_benchmark",
        "ratio",
        "Amount claimed divided by the independent benchmark estimate, 1 when there is no "
        "benchmark",
    ),
    FeatureDef("injured_count", "count", "Occupants the claim says were injured"),
    FeatureDef("declared_occupants", "count", "Occupants declared in the vehicle, at least 1"),
    FeatureDef("injured_per_occupant", "ratio", "Injured occupants divided by declared occupants"),
    FeatureDef(
        "injured_tail_probability",
        "ratio",
        "Share of real STATS19 car-type vehicles with at least this many casualties, "
        "1 when nobody is injured and never below 0.000001",
    ),
    FeatureDef("is_injury_claim", "binary", "Third party injury claim"),
    FeatureDef("is_theft", "binary", "Theft claim"),
    FeatureDef("is_windscreen", "binary", "Windscreen claim"),
    FeatureDef("police_attended_claimed", "binary", "The claimant says police attended"),
    FeatureDef(
        "collision_distance_m",
        "numeric",
        "Metres from the claim to the matched STATS19 collision, -1 unless it is an injury claim "
        "asserting police attendance with a match",
    ),
    FeatureDef(
        "collision_casualty_gap",
        "count",
        "Injured count minus casualties in the matched STATS19 record, 0 without a match",
    ),
    FeatureDef("speed_limit", "numeric", "Speed limit in mph at the loss location, 0 when unknown"),
    FeatureDef(
        "junction_staged_type",
        "binary",
        "Loss at a T junction, crossroads, roundabout or mini-roundabout",
    ),
    FeatureDef(
        "missing_contact_fields",
        "count",
        "How many of phone, email, bank account and birth year are missing",
    ),
    FeatureDef("payee_is_claimant", "binary", "The payee name equals the claimant name"),
    FeatureDef(
        "tariff_excess_ratio",
        "ratio",
        "How far the per-person injury amount is above the nearest whiplash tariff figure below "
        "it, 0.03 meaning 3 percent, -1 when not an injury claim or under the lowest figure",
    ),
)
GRAPH_FEATURES: tuple[FeatureDef, ...] = (
    FeatureDef("phone_prior_claims", "count", "Earlier claims sharing this phone number"),
    FeatureDef("email_prior_claims", "count", "Earlier claims sharing this email address"),
    FeatureDef("bank_prior_claims", "count", "Earlier claims sharing this bank account"),
    FeatureDef("vehicle_prior_claims", "count", "Earlier claims on this vehicle"),
    FeatureDef("address_prior_claims", "count", "Earlier claims from this address"),
    FeatureDef(
        "strong_link_kinds",
        "count",
        "How many of phone, email, bank account and vehicle this claim shares with an earlier "
        "claim",
    ),
    FeatureDef(
        "claimant_prior_claims_730d",
        "count",
        "Earlier claims by the same claimant in the previous 24 months",
    ),
    FeatureDef(
        "identity_variant_prior_count",
        "count",
        "Earlier claims sharing a phone or bank account under another claimant record with the "
        "same surname and a similar forename or a birth year within 3 years",
    ),
    FeatureDef(
        "narrative_near_dup_count",
        "count",
        "Earlier narratives with estimated shingle similarity of 0.6 or more, among claims with "
        "loss dates within 3 days",
    ),
    FeatureDef(
        "narrative_max_similarity",
        "ratio",
        "Highest estimated shingle similarity to an earlier narrative (0.5 or more), else 0",
    ),
    FeatureDef(
        "repairer_inflated_share_180d",
        "ratio",
        "Share of this repairer's claims in the previous 180 days at 1.5 times benchmark or more, "
        "shrunk towards zero with 3 pseudo-claims",
    ),
    FeatureDef(
        "solicitor_tariff_edge_share_180d",
        "ratio",
        "Share of this solicitor's claims in the previous 180 days just above a tariff figure, "
        "shrunk towards zero with 3 pseudo-claims",
    ),
)
SCENARIO_FEATURES: tuple[FeatureDef, ...] = (
    *(
        FeatureDef(flag, "binary", f"Scenario {code} fired for this claim")
        for flag, code in zip(FLAG_FEATURES, SCENARIO_CODES, strict=True)
    ),
    FeatureDef(COUNT_FEATURE, "count", "Number of the 13 fraud scenarios that fired"),
)
FEATURES: tuple[FeatureDef, ...] = (*CLAIM_FEATURES, *GRAPH_FEATURES, *SCENARIO_FEATURES)
FEATURE_NAMES: tuple[str, ...] = tuple(feature.name for feature in FEATURES)
# Features that stay when the scenario flags are removed: the inputs of the anomaly baseline.
RAW_FEATURE_NAMES: tuple[str, ...] = tuple(
    feature.name for feature in (*CLAIM_FEATURES, *GRAPH_FEATURES)
)


def feature_specs() -> list[dict[str, str]]:
    """The FeatureSpec records of the model bundle."""
    return [
        {"name": feature.name, "description": feature.description, "kind": feature.kind}
        for feature in FEATURES
    ]


@dataclass(frozen=True)
class FeatureTable:
    """Feature matrix in FEATURE_NAMES order, plus the auxiliary values scenarios quote."""

    claim_ids: list[str]
    matrix: NDArray[np.float64]
    aux: dict[str, FloatArray]
    scenarios: ScenarioResult

    def column(self, name: str) -> FloatArray:
        return self.matrix[:, FEATURE_NAMES.index(name)]


def build_features(
    frame: pl.DataFrame, tail: FloatArray, signatures: NDArray[np.uint32] | None = None
) -> FeatureTable:
    """All features for a claims frame in as-of order."""
    ordered = as_of_order(frame)
    if not ordered["claim_id"].equals(frame["claim_id"]):
        raise ValueError("frame must be sorted by reported_date then claim_id")
    claim, claim_aux = claim_columns(frame, tail)
    codes = (
        signatures if signatures is not None else minhash_signatures(frame["narrative"].to_list())
    )
    graph, graph_aux = graph_columns(frame, claim, codes)
    aux = {**claim_aux, **graph_aux}
    result = evaluate_scenarios({**claim, **graph, **aux})
    columns = {**claim, **graph, **scenario_columns(result)}
    matrix = np.column_stack([columns[name] for name in FEATURE_NAMES]).astype(np.float64)
    if not np.isfinite(matrix).all():
        raise ValueError("feature matrix contains NaN or infinity")
    return FeatureTable(frame["claim_id"].to_list(), matrix, aux, result)


def save_table(table: FeatureTable, path: Path) -> None:
    """Persist a table as parquet so later stages do not rebuild the slow features."""
    columns: dict[str, object] = {"claim_id": table.claim_ids}
    columns.update({name: table.matrix[:, i] for i, name in enumerate(FEATURE_NAMES)})
    columns.update({f"aux_{name}": values for name, values in table.aux.items()})
    for i, code in enumerate(SCENARIO_CODES):
        columns[f"fired_{code}"] = table.scenarios.fired[:, i]
        columns[f"severity_{code}"] = table.scenarios.severity[:, i]
    path.parent.mkdir(parents=True, exist_ok=True)
    pl.DataFrame(columns).write_parquet(path)


def load_table(path: Path) -> FeatureTable:
    frame = pl.read_parquet(path)
    aux = {
        name.removeprefix("aux_"): frame[name].to_numpy()
        for name in frame.columns
        if name.startswith("aux_")
    }
    fired = np.column_stack([frame[f"fired_{code}"].to_numpy() for code in SCENARIO_CODES])
    severity = np.column_stack([frame[f"severity_{code}"].to_numpy() for code in SCENARIO_CODES])
    matrix = np.column_stack([frame[name].to_numpy() for name in FEATURE_NAMES])
    return FeatureTable(frame["claim_id"].to_list(), matrix, aux, ScenarioResult(fired, severity))
