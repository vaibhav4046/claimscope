"""The four models: rules baseline, IsolationForest, LightGBM and a rank-blend hybrid.

Only LightGBM is deployed. The rules baseline, the IsolationForest and the hybrid exist so the
evaluation can say how much the supervised model adds over transparent rules and over an
unsupervised anomaly score. Training is single threaded with fixed seeds, so a rebuild gives
the same trees.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import product

import lightgbm as lgb
import numpy as np
import polars as pl
from numpy.typing import NDArray
from scipy.stats import rankdata
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score

from claimscope.models.constants import SEED, SPLITS

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
IntArray = NDArray[np.int64]

LGBM_PARAMS: dict[str, object] = {
    "objective": "binary",
    "learning_rate": 0.05,
    "num_leaves": 15,
    "min_data_in_leaf": 60,
    "feature_fraction": 0.8,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "lambda_l2": 5.0,
    "num_threads": 1,
    "deterministic": True,
    "force_row_wise": True,
    "seed": SEED,
    "verbosity": -1,
}
MAX_ROUNDS = 1500
EARLY_STOPPING_ROUNDS = 60
FOREST_TREES = 300
FOREST_SAMPLE = 4096
RULE_TIEBREAK = 1e-3
BLEND_STEP = 0.1


@dataclass(frozen=True)
class Splits:
    """Row indices of the three loss-date splits, and the valid rows a fit may read."""

    train: IntArray
    valid: IntArray
    test: IntArray
    # Valid claims reported before the test period began. A claim reported later was not known
    # when the model would have been built, so nothing is stopped, calibrated or chosen on it.
    fit_valid: IntArray

    def of(self, name: str) -> IntArray:
        return {"train": self.train, "valid": self.valid, "test": self.test}[name]


def split_rows(frame: pl.DataFrame) -> Splits:
    labels = frame["split"].to_numpy()
    found = {name: np.flatnonzero(labels == name) for name in SPLITS}
    if any(len(rows) == 0 for rows in found.values()):
        raise ValueError("every split (train, valid, test) must contain claims")
    test_start = frame["loss_date"].gather(found["test"].tolist()).min()
    on_time = (frame["reported_date"] < test_start).to_numpy()
    fit_valid = found["valid"][on_time[found["valid"]]]
    if len(fit_valid) == 0:
        raise ValueError("no valid claim was reported before the test period")
    return Splits(found["train"], found["valid"], found["test"], fit_valid)


def train_lightgbm(
    x_train: FloatArray,
    y_train: BoolArray,
    names: list[str],
    valid: tuple[FloatArray, BoolArray] | None = None,
    rounds: int | None = None,
) -> lgb.Booster:
    """Early-stop on the valid split, or train a fixed number of rounds when `rounds` is given
    (the hold-one-typology-out runs reuse the main model's round count and never see valid)."""
    train_set = lgb.Dataset(x_train, label=y_train.astype(np.float64), feature_name=names)
    if rounds is not None or valid is None:
        return lgb.train(LGBM_PARAMS, train_set, num_boost_round=rounds or MAX_ROUNDS)
    valid_set = lgb.Dataset(valid[0], label=valid[1].astype(np.float64), reference=train_set)
    stopping = lgb.early_stopping(EARLY_STOPPING_ROUNDS, verbose=False)
    return lgb.train(
        LGBM_PARAMS,
        train_set,
        num_boost_round=MAX_ROUNDS,
        valid_sets=[valid_set],
        callbacks=[stopping],
    )


def kept_rounds(booster: lgb.Booster) -> int:
    """Boosting rounds the model keeps: the early-stopping best iteration after training, or
    every tree once the model has been reloaded from a file (best_iteration is then -1)."""
    return booster.best_iteration if booster.best_iteration > 0 else booster.num_trees()


def raw_scores(booster: lgb.Booster, x: FloatArray) -> FloatArray:
    return np.asarray(booster.predict(x, raw_score=True), dtype=np.float64)


def fit_isolation_forest(x_train: FloatArray) -> IsolationForest:
    """Unsupervised: sees no labels, only the claim and graph features of the train split."""
    forest = IsolationForest(
        n_estimators=FOREST_TREES,
        max_samples=min(FOREST_SAMPLE, len(x_train)),
        random_state=SEED,
        n_jobs=1,
    )
    return forest.fit(x_train)


def anomaly_scores(forest: IsolationForest, x: FloatArray) -> FloatArray:
    """Higher is more anomalous."""
    return np.asarray(-forest.score_samples(x), dtype=np.float64)


def fit_rule_weights(fired: BoolArray, is_fraud: BoolArray) -> FloatArray:
    """Weight per scenario: log of how much likelier it is to fire on fraud than on honest
    claims in the train split, floored at zero so a scenario never lowers the score."""
    fraud, honest = fired[is_fraud], fired[~is_fraud]
    p_fraud = (fraud.sum(axis=0) + 0.5) / (len(fraud) + 1.0)
    p_honest = (honest.sum(axis=0) + 0.5) / (len(honest) + 1.0)
    return np.maximum(np.log(p_fraud / p_honest), 0.0)


def rules_score(fired: BoolArray, severity: FloatArray, weights: FloatArray) -> FloatArray:
    """Weighted count of fired scenarios; summed severity only breaks ties between equal counts."""
    return fired.astype(np.float64) @ weights + RULE_TIEBREAK * severity.sum(axis=1)


def percentile(scores: FloatArray) -> FloatArray:
    """Rank of each score within the set, 0 to 1, ties averaged."""
    return np.asarray(rankdata(scores) / len(scores), dtype=np.float64)


def blend(parts: list[FloatArray], weights: tuple[float, ...]) -> FloatArray:
    """Weighted mean of the parts' within-set percentile ranks."""
    return sum(
        (w * percentile(p) for w, p in zip(weights, parts, strict=True)), np.zeros(len(parts[0]))
    )


def choose_blend_weights(parts: list[FloatArray], is_fraud: BoolArray) -> tuple[float, ...]:
    """Weights on a 0.1 grid (summing to 1) that maximise average precision on the valid split.
    Order: lightgbm, rules, anomaly."""
    steps = round(1 / BLEND_STEP)
    best: tuple[float, tuple[float, ...]] = (-1.0, (1.0, 0.0, 0.0))
    for first, second in product(range(steps + 1), repeat=2):
        if first + second > steps:
            continue
        weights = (first / steps, second / steps, (steps - first - second) / steps)
        score = float(average_precision_score(is_fraud, blend(parts, weights)))
        if score > best[0]:
            best = (score, weights)
    return best[1]
