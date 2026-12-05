"""Ranking, calibration, conformal and cost metrics for one score vector on one split.

Top-k selection is tie-aware: when several claims share the score at the cut, they share the
remaining slots equally, so a coarse score (the rules baseline has few distinct values) is
neither rewarded nor punished by row order. Every function takes plain arrays and is pure.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from itertools import pairwise

import numpy as np
from numpy.typing import NDArray
from sklearn.metrics import average_precision_score, precision_recall_curve, roc_auc_score

from claimscope.models.calibration import conformal_labels
from claimscope.models.constants import (
    CALIBRATION_EDGES,
    INVESTIGATION_COST_GBP,
    PR_CURVE_POINTS,
    RECOVERY_SHARE,
    REVIEW_PERCENT_GRID,
    TOP_PERCENTS,
)

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]

DIGITS = 6


def rounded(value: float) -> float:
    return round(float(value), DIGITS)


def slots(count: int, percent: float) -> int:
    """Claims reviewed when `percent` of `count` are reviewed, at least one."""
    return min(count, max(1, round(count * percent / 100.0)))


def selection_weights(scores: FloatArray, take: int) -> FloatArray:
    """1 for claims scoring above the take-th largest score, an equal share of the remaining
    slots for claims tied with it, 0 below. The weights sum to `take`."""
    count = len(scores)
    cut = np.partition(scores, count - take)[count - take]
    above = scores > cut
    tied = scores == cut
    weights: FloatArray = above.astype(np.float64)
    weights[tied] = (take - int(above.sum())) / int(tied.sum())
    return weights


@dataclass(frozen=True)
class TopPoint:
    top_pct: float
    precision: float
    recall: float
    lift: float

    def as_json(self) -> dict[str, float]:
        return {
            "topPct": self.top_pct,
            "precision": rounded(self.precision),
            "recall": rounded(self.recall),
            "lift": rounded(self.lift),
        }


def top_points(
    scores: FloatArray, is_fraud: BoolArray, percents: tuple[float, ...] = TOP_PERCENTS
) -> list[TopPoint]:
    """Precision, recall and lift when the top share of claims is flagged."""
    fraud = is_fraud.astype(np.float64)
    total, base_rate = float(fraud.sum()), float(fraud.mean())
    points = []
    for percent in percents:
        take = slots(len(scores), percent)
        found = float(selection_weights(scores, take) @ fraud)
        precision = found / take
        points.append(TopPoint(percent, precision, found / total, precision / base_rate))
    return points


def pr_auc(scores: FloatArray, is_fraud: BoolArray) -> float:
    return float(average_precision_score(is_fraud, scores))


def roc_auc(scores: FloatArray, is_fraud: BoolArray) -> float:
    return float(roc_auc_score(is_fraud, scores))


def pr_curve(scores: FloatArray, is_fraud: BoolArray) -> list[dict[str, float]]:
    """PR_CURVE_POINTS evenly spaced recall levels with the interpolated precision at each: the
    best precision reached at that recall or higher."""
    precision, recall, _ = precision_recall_curve(is_fraud, scores)
    recall, precision = recall[::-1], precision[::-1]
    best_from_here = np.maximum.accumulate(precision[::-1])[::-1]
    points = []
    for level in np.linspace(0.0, 1.0, PR_CURVE_POINTS):
        index = min(int(np.searchsorted(recall, level, side="left")), len(recall) - 1)
        points.append({"recall": rounded(level), "precision": rounded(best_from_here[index])})
    return points


def calibration_bins(
    probability: FloatArray, is_fraud: BoolArray, edges: tuple[float, ...] = CALIBRATION_EDGES
) -> list[dict[str, float | int]]:
    """Mean predicted probability against the observed fraud rate, per non-empty bin."""
    bins = []
    for index, (low, high) in enumerate(pairwise(edges)):
        last = index == len(edges) - 2
        member = (probability >= low) & ((probability <= high) if last else (probability < high))
        if not member.any():
            continue
        bins.append(
            {
                "bin": index,
                "meanPredicted": rounded(probability[member].mean()),
                "observedRate": rounded(is_fraud[member].mean()),
                "n": int(member.sum()),
            }
        )
    return bins


def cost_curve(
    scores: FloatArray, is_fraud: BoolArray, amounts: FloatArray
) -> list[dict[str, float]]:
    """Reviewing the top share of claims by score: the share of fraud value found, and the
    saving after the cost of every review. Saving = recovery share of the fraud value found,
    minus the investigation cost of each claim reviewed. Totals are for the whole split."""
    fraud_value = amounts * is_fraud
    total = float(fraud_value.sum())
    rows = []
    for percent in REVIEW_PERCENT_GRID:
        take = slots(len(scores), percent)
        caught = float(selection_weights(scores, take) @ fraud_value)
        saving = RECOVERY_SHARE * caught - INVESTIGATION_COST_GBP * take
        rows.append(
            {
                "reviewPct": float(percent),
                "fraudValueCaughtShare": rounded(caught / total),
                "netSavingGbp": round(saving, 2),
            }
        )
    return rows


def conformal_summary(
    probability: FloatArray, is_fraud: BoolArray, qhat: float, alpha: float
) -> dict[str, float]:
    """Coverage is the share of claims whose true outcome is in the prediction set."""
    labels = conformal_labels(probability, qhat)
    fraud_in = (1.0 - probability) <= qhat
    honest_in = probability <= qhat
    covered = np.where(is_fraud, fraud_in, honest_in)
    return {
        "alpha": alpha,
        "coverage": rounded(covered.mean()),
        "flagShare": rounded((labels == "flag").mean()),
        "clearShare": rounded((labels == "clear").mean()),
        "uncertainShare": rounded((labels == "uncertain").mean()),
    }


def class_coverage(probability: FloatArray, is_fraud: BoolArray, qhat: float) -> dict[str, float]:
    """Coverage of fraud claims and of honest claims separately. Marginal coverage can sit at
    the target while one class is far below it, which the headline number hides."""
    return {
        "fraud": rounded(((1.0 - probability) <= qhat)[is_fraud].mean()),
        "honest": rounded((probability <= qhat)[~is_fraud].mean()),
    }


def flagged_share(flag: BoolArray, member: BoolArray) -> float:
    count = int(member.sum())
    return 0.0 if count == 0 else float(flag[member].sum()) / count


def expected_calibration_error(probability: FloatArray, is_fraud: BoolArray) -> float:
    bins = calibration_bins(probability, is_fraud)
    total = sum(int(b["n"]) for b in bins)
    gap = sum(abs(float(b["meanPredicted"]) - float(b["observedRate"])) * int(b["n"]) for b in bins)
    return gap / total if total else math.nan
