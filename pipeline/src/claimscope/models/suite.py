"""The four-model suite as one fitted object, so the main build and every hold-out refit use the
same recipe.

LightGBM is the deployed model. The rules baseline, the IsolationForest and the rank-blend hybrid
exist to show what the supervised model adds. Each refit sees only the rows it is given, so the
hold-one-typology-out runs can pass a train split with one fraud pattern removed.
"""

from __future__ import annotations

from dataclasses import dataclass

import lightgbm as lgb
import numpy as np
from numpy.typing import NDArray
from sklearn.ensemble import IsolationForest

from claimscope.models.features import FEATURE_NAMES, RAW_FEATURE_NAMES
from claimscope.models.train import (
    anomaly_scores,
    blend,
    choose_blend_weights,
    fit_isolation_forest,
    fit_rule_weights,
    kept_rounds,
    raw_scores,
    rules_score,
    train_lightgbm,
)

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
IntArray = NDArray[np.int64]

MODEL_ORDER = ("rules", "anomaly", "lightgbm", "hybrid")


@dataclass(frozen=True)
class ModelInputs:
    """Everything the suite reads for every claim, in row order."""

    x: FloatArray
    is_fraud: BoolArray
    fired: BoolArray
    severity: FloatArray

    @property
    def raw_x(self) -> FloatArray:
        """The claim and graph features, without the scenario flags (the anomaly model's input)."""
        return self.x[:, : len(RAW_FEATURE_NAMES)]


@dataclass(frozen=True)
class Suite:
    booster: lgb.Booster
    forest: IsolationForest
    rule_weights: FloatArray
    blend_weights: tuple[float, ...]

    @property
    def rounds(self) -> int:
        """Boosting rounds kept, which a hold-out refit reuses instead of early stopping."""
        return kept_rounds(self.booster)


def component_scores(
    booster: lgb.Booster,
    forest: IsolationForest,
    weights: FloatArray,
    inputs: ModelInputs,
    rows: IntArray,
) -> dict[str, FloatArray]:
    return {
        "lightgbm": raw_scores(booster, inputs.x[rows]),
        "rules": rules_score(inputs.fired[rows], inputs.severity[rows], weights),
        "anomaly": anomaly_scores(forest, inputs.raw_x[rows]),
    }


def hybrid_score(parts: dict[str, FloatArray], weights: tuple[float, ...]) -> FloatArray:
    return blend([parts["lightgbm"], parts["rules"], parts["anomaly"]], weights)


def fit_suite(
    inputs: ModelInputs, train: IntArray, valid: IntArray, rounds: int | None = None
) -> Suite:
    """Fit all models on `train`. LightGBM early-stops on `valid` unless `rounds` is fixed, and
    the blend weights are chosen on `valid`. Nothing here reads the test split."""
    names = list(FEATURE_NAMES)
    stopper = None if rounds is not None else (inputs.x[valid], inputs.is_fraud[valid])
    booster = train_lightgbm(inputs.x[train], inputs.is_fraud[train], names, stopper, rounds)
    forest = fit_isolation_forest(inputs.raw_x[train])
    weights = fit_rule_weights(inputs.fired[train], inputs.is_fraud[train])
    parts = component_scores(booster, forest, weights, inputs, valid)
    mix = choose_blend_weights(
        [parts["lightgbm"], parts["rules"], parts["anomaly"]], inputs.is_fraud[valid]
    )
    return Suite(booster, forest, weights, mix)


def score_rows(suite: Suite, inputs: ModelInputs, rows: IntArray) -> dict[str, FloatArray]:
    """Score of each model for `rows`. The hybrid ranks within these rows."""
    parts = component_scores(suite.booster, suite.forest, suite.rule_weights, inputs, rows)
    return {**parts, "hybrid": hybrid_score(parts, suite.blend_weights)}
