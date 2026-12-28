"""Feature groups and the leave-one-group-out ablation of the LightGBM model.

Every one of the 45 features sits in exactly one group, and a test holds the partition. Each
ablation retrains LightGBM with the same hyperparameters and seeds on the train split, stops
early on valid, and scores the untouched test split. The retrained models are measurements, not
the deployed model.

A scenario flag belongs to the group of the signal it reads. `scenario_count` is the sum of the
13 flags, so it would hand a removed group's flags straight back: every ablation drops it too,
and it also stands as a group of its own.
"""

from __future__ import annotations

from typing import Final

import numpy as np
from numpy.typing import NDArray

from claimscope.models import evaluation as ev
from claimscope.models.bundle import JsonDict
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.scenarios import COUNT_FEATURE
from claimscope.models.suite import ModelInputs
from claimscope.models.train import Splits, raw_scores, train_lightgbm

COUNT_GROUP: Final = "scenario count"
GROUPS: Final[dict[str, tuple[str, ...]]] = {
    "link and graph": (
        "phone_prior_claims",
        "email_prior_claims",
        "bank_prior_claims",
        "vehicle_prior_claims",
        "address_prior_claims",
        "strong_link_kinds",
        "claimant_prior_claims_730d",
        "identity_variant_prior_count",
        "repairer_inflated_share_180d",
        "solicitor_tariff_edge_share_180d",
        "scenario_shared_contact_cluster",
        "scenario_repairer_hotspot",
        "scenario_solicitor_hotspot",
        "scenario_repeat_claimant",
        "scenario_identity_mismatch",
    ),
    "collision": (
        "police_attended_claimed",
        "collision_distance_m",
        "collision_casualty_gap",
        "speed_limit",
        "junction_staged_type",
        "scenario_collision_not_found",
        "scenario_night_low_speed",
    ),
    "narrative and text": (
        "narrative_near_dup_count",
        "narrative_max_similarity",
        "scenario_narrative_duplicate",
    ),
    "amount and benchmark": (
        "amount_claimed",
        "amount_over_benchmark",
        "tariff_excess_ratio",
        "scenario_amount_outlier",
        "scenario_tariff_boundary",
    ),
    "timing": (
        "report_lag_days",
        "policy_age_days",
        "scenario_early_claim",
        "scenario_late_reporting",
    ),
    "claim profile": (
        "injured_count",
        "declared_occupants",
        "injured_per_occupant",
        "injured_tail_probability",
        "is_injury_claim",
        "is_theft",
        "is_windscreen",
        "missing_contact_fields",
        "payee_is_claimant",
        "scenario_phantom_occupants",
    ),
    COUNT_GROUP: (COUNT_FEATURE,),
}


def removed_features(group: str) -> tuple[str, ...]:
    """The features an ablation of `group` takes out: the group, and the flag count."""
    members = GROUPS[group]
    return members if COUNT_FEATURE in members else (*members, COUNT_FEATURE)


def kept_columns(group: str) -> list[int]:
    """Columns of the feature matrix that survive the ablation of `group`."""
    dropped = set(removed_features(group))
    return [index for index, name in enumerate(FEATURE_NAMES) if name not in dropped]


def ablation_row(group: str, inputs: ModelInputs, splits: Splits) -> JsonDict:
    """Retrain without `group` and score the test split."""
    keep = kept_columns(group)
    names = [FEATURE_NAMES[index] for index in keep]
    x, y = inputs.x[:, keep], inputs.is_fraud
    valid = (x[splits.fit_valid], y[splits.fit_valid])
    booster = train_lightgbm(x[splits.train], y[splits.train], names, valid)
    scores = raw_scores(booster, x[splits.test])
    fraud: NDArray[np.bool_] = y[splits.test]
    return {
        "group": group,
        "featuresRemoved": len(FEATURE_NAMES) - len(keep),
        "prAuc": ev.rounded(ev.pr_auc(scores, fraud)),
        "rocAuc": ev.rounded(ev.roc_auc(scores, fraud)),
    }


def ablation_rows(inputs: ModelInputs, splits: Splits) -> list[JsonDict]:
    """One row per feature group, in the order of GROUPS. Slow: one LightGBM fit per group."""
    return [ablation_row(group, inputs, splits) for group in GROUPS]
