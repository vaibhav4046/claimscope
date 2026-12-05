"""Probability calibration, risk bands and split conformal labels for the deployed model.

Isotonic regression maps sigmoid(raw) to a calibrated probability. It is fitted on the first
half of the valid split by loss date. Split conformal prediction is fitted on the second half,
so the conformal quantile is computed on claims the calibration never saw. Band cut points are
quantiles of the calibrated probability on valid, chosen so that roughly 5, 2 and 0.5 percent of
valid claims land in medium-or-above, high-or-above and critical.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import polars as pl
from numpy.typing import NDArray
from sklearn.isotonic import IsotonicRegression

from claimscope.models.constants import (
    BAND_FLAG_RATES,
    CONFORMAL_ALPHA,
    ISOTONIC_FLOOR,
    ISOTONIC_SLOPE,
)

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]

BANDS = ("low", "medium", "high", "critical")


def sigmoid(raw: FloatArray) -> FloatArray:
    return np.asarray(1.0 / (1.0 + np.exp(-raw)), dtype=np.float64)


@dataclass(frozen=True)
class Calibrator:
    """Piecewise-linear map from sigmoid(raw) to probability, clamped at both ends."""

    x: FloatArray
    y: FloatArray

    def __post_init__(self) -> None:
        if len(self.x) < 2 or len(self.x) != len(self.y):
            raise ValueError("calibration needs at least two knots, one y per x")
        if not (np.diff(self.x) > 0).all():
            raise ValueError("calibration x must be strictly ascending")
        if not (np.diff(self.y) >= 0).all():
            raise ValueError("calibration y must be non-decreasing")
        if self.y.min() < 0.0 or self.y.max() > 1.0:
            raise ValueError("calibrated probabilities must lie in [0, 1]")

    def probability(self, raw: FloatArray) -> FloatArray:
        return interpolate(self.x, self.y, sigmoid(raw))


def interpolate(x: FloatArray, y: FloatArray, p: FloatArray) -> FloatArray:
    """The scoring spec's piecewise-linear map, held flat outside the first and last knot. A
    point exactly on a knot lands in the segment that starts there, as in the TypeScript scorer."""
    hi = np.clip(np.searchsorted(x, p, side="right"), 1, len(x) - 1)
    lo = hi - 1
    inside = y[lo] + ((p - x[lo]) / (x[hi] - x[lo])) * (y[hi] - y[lo])
    below, above = p <= x[0], p >= x[-1]
    return np.asarray(np.where(below, y[0], np.where(above, y[-1], inside)), dtype=np.float64)


def fit_calibrator(raw: FloatArray, is_fraud: BoolArray) -> Calibrator:
    """Isotonic regression with a floor and ceiling so no claim gets a probability of exactly
    0 or 1, which a few thousand calibration claims cannot justify. A strong model makes the
    isotonic steps very wide at the top (here, the top 1.7 percent of claims share a single
    value), so bands could not be cut at 0.5 or 2 percent. Blending in a small share of
    sigmoid(raw) itself keeps the map strictly increasing, and costs at most that share of
    calibration error."""
    p0 = sigmoid(raw)
    model = IsotonicRegression(
        y_min=ISOTONIC_FLOOR, y_max=1.0 - ISOTONIC_FLOOR, increasing=True, out_of_bounds="clip"
    )
    model.fit(p0, is_fraud.astype(np.float64))
    knots_x = np.asarray(model.X_thresholds_, dtype=np.float64)
    knots_y = np.asarray(model.y_thresholds_, dtype=np.float64)
    keep = np.r_[True, np.diff(knots_x) > 0]
    knots_x, knots_y = knots_x[keep], np.maximum.accumulate(knots_y[keep])
    if len(knots_x) < 2:
        knots_x, knots_y = np.array([0.0, 1.0]), np.repeat(knots_y[:1], 2)
    return Calibrator(knots_x, (1.0 - ISOTONIC_SLOPE) * knots_y + ISOTONIC_SLOPE * knots_x)


def conformal_quantile(probability: FloatArray, is_fraud: BoolArray, alpha: float) -> float:
    """The (1 - alpha) quantile, with the finite-sample correction, of the nonconformity score:
    one minus the probability given to the true class."""
    scores = np.where(is_fraud, 1.0 - probability, probability)
    rank = math.ceil((len(scores) + 1) * (1.0 - alpha))
    if rank > len(scores):
        return 1.0
    return float(np.sort(scores)[rank - 1])


def conformal_labels(probability: FloatArray, qhat: float) -> NDArray[np.str_]:
    """flag when only fraud is in the prediction set, clear when only honest, else uncertain."""
    includes_fraud = (1.0 - probability) <= qhat
    includes_honest = probability <= qhat
    labels = np.full(len(probability), "uncertain", dtype="<U9")
    labels[includes_fraud & ~includes_honest] = "flag"
    labels[includes_honest & ~includes_fraud] = "clear"
    return labels


def band_cuts(probability: FloatArray, rates: dict[str, float] | None = None) -> dict[str, float]:
    """Cut points so that about `rates` of the claims reach each band. Each cut sits midway
    between the last claim that reaches the band and the first that does not, so no claim is
    left on a boundary that the two languages' exp() could round to different sides. Cuts are
    nudged apart when a plateau would make two of them equal."""
    chosen = rates or BAND_FLAG_RATES
    ranked = np.sort(probability)[::-1]
    cuts: dict[str, float] = {}
    previous = 0.0
    for band in ("medium", "high", "critical"):
        take = min(max(math.ceil(chosen[band] * len(ranked)), 1), len(ranked) - 1)
        value = float((ranked[take - 1] + ranked[take]) / 2.0)
        if value <= previous:
            value = float(np.nextafter(previous, 1.0))
        cuts[band] = value
        previous = value
    return cuts


def band_labels(probability: FloatArray, cuts: dict[str, float]) -> NDArray[np.str_]:
    labels = np.full(len(probability), "low", dtype="<U8")
    labels[probability >= cuts["medium"]] = "medium"
    labels[probability >= cuts["high"]] = "high"
    labels[probability >= cuts["critical"]] = "critical"
    return labels


@dataclass(frozen=True)
class Calibration:
    """Everything fitted on the valid split."""

    calibrator: Calibrator
    qhat: float
    alpha: float
    cuts: dict[str, float]
    fit_rows: int
    conformal_rows: int


def split_valid_by_date(loss_dates: pl.Series) -> tuple[NDArray[np.intp], NDArray[np.intp]]:
    """Positions of the first and second half of the valid split in loss-date order."""
    order = np.argsort(loss_dates.cast(pl.Int32).to_numpy(), kind="stable")
    half = len(order) // 2
    return order[:half], order[half:]


def fit_calibration(
    raw: FloatArray,
    is_fraud: BoolArray,
    loss_dates: pl.Series,
    alpha: float = CONFORMAL_ALPHA,
) -> Calibration:
    """Fit isotonic on the first half, conformal on the second, band cuts on all of valid."""
    first, second = split_valid_by_date(loss_dates)
    calibrator = fit_calibrator(raw[first], is_fraud[first])
    probability = calibrator.probability(raw)
    qhat = conformal_quantile(probability[second], is_fraud[second], alpha)
    return Calibration(calibrator, qhat, alpha, band_cuts(probability), len(first), len(second))
