"""Diagnostics on the test split: hold-one-typology-out, drift, fairness and trap behaviour.

All of them report what the numbers are, including when they are weak. The data is simulated,
so a hold-out result says how the stack handles an injected pattern it never saw, not how it
would handle real fraud.
"""

from __future__ import annotations

import lightgbm as lgb
import numpy as np
from numpy.typing import NDArray

from claimscope.models.constants import (
    FAIRNESS_ATTRIBUTES,
    HOLDOUT_FLAG_PERCENT,
    PSI_BINS,
    PSI_FLOOR,
    TRAPS,
    TYPOLOGIES,
)
from claimscope.models.evaluation import flagged_share, rounded, selection_weights, slots
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.suite import MODEL_ORDER, ModelInputs, fit_suite, score_rows
from claimscope.models.train import Splits, raw_scores

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
IntArray = NDArray[np.int64]

SCORE_DRIFT_NAME = "model_score"
FLAGGED_BANDS = ("high", "critical")
UNKNOWN_GROUP = "unknown"

TRAP_MEANING = {
    "prompt_injection": (
        "Narratives carry instructions aimed at an AI reader. The scoring model reads no "
        "narrative text, only overlap with earlier narratives, so injected text cannot steer it."
    ),
    "honest_but_odd": "Honest claims with risky-looking but innocent traits.",
    "guilt_by_association": "Honest claimants who share an address with other claimants.",
    "name_collision": (
        "Honest claimants whose names resemble sanctions list entries. Payee screening handles "
        "these, and the scoring model never sees names."
    ),
    "missing_data": "Claims with some contact details missing, nine in ten of them honest.",
    "late_drift": "Claims after 1 July 2024, when amounts rise and ring activity shifts.",
}


def psi(expected: FloatArray, actual: FloatArray) -> float:
    """Population stability index of `actual` against `expected`. Features with few distinct
    values are compared value by value, others in deciles of `expected`."""
    values = np.unique(expected)
    if len(values) <= PSI_BINS:
        edges = np.sort(np.unique(np.concatenate([values, np.unique(actual)])))
        base = np.searchsorted(edges, expected)
        seen = np.searchsorted(edges, actual)
        size = len(edges)
    else:
        edges = np.unique(np.quantile(expected, np.linspace(0, 1, PSI_BINS + 1)[1:-1]))
        base = np.searchsorted(edges, expected, side="right")
        seen = np.searchsorted(edges, actual, side="right")
        size = len(edges) + 1
    e = np.maximum(np.bincount(base, minlength=size) / len(expected), PSI_FLOOR)
    a = np.maximum(np.bincount(seen, minlength=size) / len(actual), PSI_FLOOR)
    return float(np.sum((a - e) * np.log(a / e)))


def drift_rows(
    x_train: FloatArray, x_late: FloatArray, raw_train: FloatArray, raw_late: FloatArray
) -> list[dict[str, float | str]]:
    """PSI of every feature, and of the raw model score, last test quarter against train."""
    rows: list[dict[str, float | str]] = [
        {"feature": name, "psi": rounded(psi(x_train[:, i], x_late[:, i]))}
        for i, name in enumerate(FEATURE_NAMES)
    ]
    rows.append({"feature": SCORE_DRIFT_NAME, "psi": rounded(psi(raw_train, raw_late))})
    return sorted(rows, key=lambda row: (-float(row["psi"]), str(row["feature"])))


def importance_rows(booster: lgb.Booster) -> list[dict[str, float | str]]:
    """Total split gain of each feature in the deployed model, largest first."""
    gains = booster.feature_importance(importance_type="gain")
    rows: list[dict[str, float | str]] = [
        {"feature": name, "gain": round(float(gain), 4)}
        for name, gain in zip(FEATURE_NAMES, gains, strict=True)
    ]
    return sorted(rows, key=lambda row: (-float(row["gain"]), str(row["feature"])))


def fairness_rows(
    groups: dict[str, NDArray[np.str_]], flag: BoolArray, is_fraud: BoolArray
) -> list[dict[str, float | int | str]]:
    """Flag rate and fraud rate of each group, for each audit attribute. The attributes are
    never model inputs; the flag is a high or critical band."""
    rows: list[dict[str, float | int | str]] = []
    for attribute in FAIRNESS_ATTRIBUTES:
        labels = groups[attribute]
        for group in sorted(set(labels.tolist())):
            member = labels == group
            rows.append(
                {
                    "attribute": attribute,
                    "group": group,
                    "n": int(member.sum()),
                    "flagRate": rounded(flagged_share(flag, member)),
                    "fraudRate": rounded(flagged_share(is_fraud, member)),
                }
            )
    return rows


def trap_note(trap: str, member: BoolArray, flag: BoolArray, is_fraud: BoolArray) -> str:
    """What the cohort is and how many of its claims were flagged, honestly worded."""
    count, fraud = int(member.sum()), int((member & is_fraud).sum())
    flagged = int((member & flag).sum())
    caught = int((member & flag & is_fraud).sum())
    lead = (
        f"{flagged} of {count} test claims score high or critical, against {fraud} that are "
        f"fraud by construction. {TRAP_MEANING[trap]}"
    )
    if fraud == 0:
        tail = (
            "No honest claim is flagged."
            if flagged == 0
            else (f"All {flagged} flags are false positives.")
        )
    else:
        tail = (
            f"It flags {caught} of the {fraud} fraud claims and {flagged - caught} honest claims."
        )
    return f"{lead} {tail}"


def trap_rows(
    trap: NDArray[np.str_], flag: BoolArray, is_fraud: BoolArray
) -> list[dict[str, float | int | str]]:
    rows: list[dict[str, float | int | str]] = []
    for name in TRAPS:
        member = trap == name
        rows.append(
            {
                "trap": name,
                "n": int(member.sum()),
                "flaggedShare": rounded(flagged_share(flag, member)),
                "fraudRate": rounded(flagged_share(is_fraud, member)),
                "note": trap_note(name, member, flag, is_fraud),
            }
        )
    return rows


def recall_at_budget(scores: FloatArray, member: BoolArray) -> float:
    """Share of `member` found when the top HOLDOUT_FLAG_PERCENT of the split is flagged."""
    take = slots(len(scores), HOLDOUT_FLAG_PERCENT)
    return float(selection_weights(scores, take) @ member.astype(np.float64)) / float(member.sum())


def holdout_rows(
    inputs: ModelInputs,
    splits: Splits,
    typology: dict[str, BoolArray],
    rounds: int,
) -> list[dict[str, object]]:
    """For each typology: refit every model without that pattern in train (and in the valid rows
    that choose the blend), then score the untouched test split. `recall` is per model at a
    5 percent flag budget. `flaggedShare` is the share of the pattern's test claims whose
    held-out LightGBM score reaches the 95th percentile of the same model's valid scores, the
    cut a deployed model would carry from valid to test."""
    rows: list[dict[str, object]] = []
    for name in TYPOLOGIES:
        drop = typology[name]
        suite = fit_suite(
            inputs,
            splits.train[~drop[splits.train]],
            splits.fit_valid[~drop[splits.fit_valid]],
            rounds,
        )
        scores = score_rows(suite, inputs, splits.test)
        member = drop[splits.test]
        cut = np.quantile(
            raw_scores(suite.booster, inputs.x[splits.fit_valid]), 1.0 - HOLDOUT_FLAG_PERCENT / 100
        )
        rows.append(
            {
                "typology": name,
                "recall": {m: rounded(recall_at_budget(scores[m], member)) for m in MODEL_ORDER},
                "flaggedShare": rounded(float((scores["lightgbm"][member] >= cut).mean())),
            }
        )
    return rows
