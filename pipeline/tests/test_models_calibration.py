"""Calibration, conformal labels and risk bands."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import polars as pl
import pytest

from claimscope.models.calibration import (
    BANDS,
    Calibrator,
    band_cuts,
    band_labels,
    conformal_labels,
    conformal_quantile,
    fit_calibration,
    fit_calibrator,
    interpolate,
    sigmoid,
    split_valid_by_date,
)
from claimscope.models.constants import BAND_FLAG_RATES, ISOTONIC_FLOOR
from claimscope.models.reference import interpolate as scalar_interpolate


def synthetic(count: int = 6000, seed: int = 1) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    raw = rng.normal(-3.0, 2.5, size=count)
    fraud = rng.random(count) < sigmoid(raw)
    return raw, fraud


def test_calibrator_is_strictly_increasing_and_inside_the_unit_interval() -> None:
    raw, fraud = synthetic()
    calibrator = fit_calibrator(raw, fraud)
    assert (np.diff(calibrator.x) > 0).all()
    assert (np.diff(calibrator.y) > 0).all()
    assert calibrator.y.min() >= ISOTONIC_FLOOR * 0.99
    assert calibrator.y.max() <= 1.0
    probability = calibrator.probability(raw)
    assert probability.min() >= 0.0
    assert probability.max() <= 1.0


def test_calibrated_probability_tracks_the_observed_rate() -> None:
    raw, fraud = synthetic(20000)
    probability = fit_calibrator(raw, fraud).probability(raw)
    for low, high in ((0.0, 0.02), (0.02, 0.2), (0.2, 1.0)):
        member = (probability >= low) & (probability < high)
        assert abs(probability[member].mean() - fraud[member].mean()) < 0.04


def test_calibrator_rejects_bad_knots() -> None:
    with pytest.raises(ValueError, match="strictly ascending"):
        Calibrator(np.array([0.1, 0.1]), np.array([0.1, 0.2]))
    with pytest.raises(ValueError, match="non-decreasing"):
        Calibrator(np.array([0.1, 0.2]), np.array([0.3, 0.2]))
    with pytest.raises(ValueError, match="at least two"):
        Calibrator(np.array([0.1]), np.array([0.1]))
    with pytest.raises(ValueError, match=r"in \[0, 1\]"):
        Calibrator(np.array([0.1, 0.2]), np.array([0.3, 1.2]))


def test_vector_and_scalar_interpolation_agree_and_clamp() -> None:
    x = np.array([0.1, 0.4, 0.7])
    y = np.array([0.0, 0.5, 1.0])
    points = np.array([0.0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.9])
    got = interpolate(x, y, points)
    want = [scalar_interpolate(x.tolist(), y.tolist(), float(p)) for p in points]
    assert got.tolist() == want
    assert got[0] == 0.0
    assert got[-1] == 1.0
    assert got[3] == 0.5


def test_conformal_quantile_has_finite_sample_coverage() -> None:
    raw, fraud = synthetic(8000, seed=4)
    probability = fit_calibrator(raw[:4000], fraud[:4000]).probability(raw)
    qhat = conformal_quantile(probability[4000:6000], fraud[4000:6000], 0.1)
    hold, truth = probability[6000:], fraud[6000:]
    covered = np.where(truth, (1 - hold) <= qhat, hold <= qhat)
    assert covered.mean() >= 0.9 - 0.02


def test_conformal_quantile_is_one_when_too_few_points() -> None:
    assert conformal_quantile(np.array([0.2, 0.9]), np.array([False, True]), 0.1) == 1.0


def test_conformal_labels() -> None:
    probability = np.array([0.99, 0.01, 0.5, 0.5])
    assert conformal_labels(probability[:3], 0.05).tolist() == ["flag", "clear", "uncertain"]
    assert conformal_labels(probability[3:], 0.6).tolist() == ["uncertain"]
    assert conformal_labels(np.array([0.2]), 0.8).tolist() == ["uncertain"]


def test_band_cuts_hit_the_target_flag_rates() -> None:
    probability = np.random.default_rng(2).random(40000) ** 4
    cuts = band_cuts(probability)
    assert cuts["medium"] < cuts["high"] < cuts["critical"]
    labels = band_labels(probability, cuts)
    reach = {
        "medium": (labels != "low").mean(),
        "high": np.isin(labels, ["high", "critical"]).mean(),
        "critical": (labels == "critical").mean(),
    }
    for band, rate in BAND_FLAG_RATES.items():
        assert reach[band] == pytest.approx(rate, abs=2e-4)
    assert set(labels.tolist()) <= set(BANDS)


def test_band_cuts_stay_strictly_ascending_on_a_plateau() -> None:
    cuts = band_cuts(np.full(1000, 0.5))
    assert 0.0 < cuts["medium"] < cuts["high"] < cuts["critical"] <= 1.0


def test_no_claim_sits_on_a_band_edge() -> None:
    probability = np.random.default_rng(5).random(5000)
    cuts = band_cuts(probability)
    for cut in cuts.values():
        assert not np.isin(cut, probability)


def test_valid_halves_are_ordered_by_loss_date() -> None:
    days = [3, 1, 4, 2, 6, 5]
    dates = pl.Series("loss_date", [date(2023, 7, 1) + timedelta(days=d) for d in days])
    first, second = split_valid_by_date(dates)
    assert sorted(first.tolist() + second.tolist()) == list(range(6))
    assert max(days[i] for i in first) < min(days[i] for i in second)


def test_fit_calibration_uses_separate_halves() -> None:
    raw, fraud = synthetic(4000, seed=9)
    dates = pl.Series(
        "loss_date", [date(2023, 7, 1) + timedelta(days=i % 180) for i in range(4000)]
    )
    calibration = fit_calibration(raw, fraud, dates)
    assert calibration.fit_rows + calibration.conformal_rows == 4000
    assert 0.0 <= calibration.qhat <= 1.0
    assert calibration.alpha == 0.1
    assert calibration.cuts["medium"] < calibration.cuts["high"] < calibration.cuts["critical"]
