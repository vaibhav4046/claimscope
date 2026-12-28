"""Ranking, cost, calibration and conformal metrics, and the test-split diagnostics."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import numpy as np
import polars as pl
import pytest

from claimscope.models import stages_metrics
from claimscope.models.constants import INVESTIGATION_COST_GBP, PR_CURVE_POINTS, RECOVERY_SHARE
from claimscope.models.diagnostics import (
    SCORE_DRIFT_NAME,
    drift_rows,
    fairness_rows,
    psi,
    recall_at_budget,
    trap_note,
    trap_rows,
)
from claimscope.models.evaluation import (
    calibration_bins,
    class_coverage,
    conformal_summary,
    cost_curve,
    expected_calibration_error,
    flagged_share,
    pr_auc,
    pr_curve,
    roc_auc,
    selection_weights,
    slots,
    top_points,
)
from claimscope.models.features import FEATURE_NAMES


def test_selection_weights_split_ties_and_sum_to_the_slots() -> None:
    scores = np.array([5.0, 3.0, 3.0, 3.0, 1.0])
    weights = selection_weights(scores, 3)
    assert weights.tolist() == pytest.approx([1.0, 2 / 3, 2 / 3, 2 / 3, 0.0])
    assert weights.sum() == pytest.approx(3.0)
    assert selection_weights(scores, 5).tolist() == [1.0] * 5
    assert selection_weights(scores, 1).tolist() == [1.0, 0.0, 0.0, 0.0, 0.0]


def test_slots_never_below_one_or_above_the_count() -> None:
    assert slots(1000, 0.01) == 1
    assert slots(1000, 5) == 50
    assert slots(10, 150) == 10


def test_top_points_on_a_ranking_with_known_answers() -> None:
    scores = np.arange(100, 0, -1, dtype=float)
    fraud = np.zeros(100, dtype=bool)
    fraud[:4] = True
    points = top_points(scores, fraud, (2, 4, 10))
    assert (points[0].precision, points[0].recall) == (1.0, 0.5)
    assert points[1].recall == 1.0
    assert points[2].precision == pytest.approx(0.4)
    assert points[2].lift == pytest.approx(0.4 / 0.04)
    assert points[0].as_json()["topPct"] == 2


def test_a_constant_score_is_neither_rewarded_nor_punished() -> None:
    fraud = np.zeros(1000, dtype=bool)
    fraud[:50] = True
    points = top_points(np.ones(1000), fraud, (10,))
    assert points[0].precision == pytest.approx(0.05)
    assert points[0].lift == pytest.approx(1.0)


def test_auc_of_a_perfect_and_a_random_score() -> None:
    rng = np.random.default_rng(0)
    fraud = rng.random(4000) < 0.1
    perfect = fraud.astype(float) + rng.random(4000) * 0.1
    assert pr_auc(perfect, fraud) == pytest.approx(1.0)
    assert roc_auc(perfect, fraud) == pytest.approx(1.0)
    noise = rng.random(4000)
    assert roc_auc(noise, fraud) == pytest.approx(0.5, abs=0.05)
    assert pr_auc(noise, fraud) == pytest.approx(fraud.mean(), abs=0.04)


def test_pr_curve_has_the_requested_points_and_falls() -> None:
    rng = np.random.default_rng(1)
    fraud = rng.random(3000) < 0.1
    curve = pr_curve(fraud + rng.normal(0, 0.6, 3000), fraud)
    assert len(curve) == PR_CURVE_POINTS
    assert curve[0]["recall"] == 0.0
    assert curve[-1]["recall"] == 1.0
    precision = [point["precision"] for point in curve]
    assert precision == sorted(precision, reverse=True)
    assert all(0.0 <= p <= 1.0 for p in precision)


def test_calibration_bins_cover_every_claim_once() -> None:
    probability = np.array([0.0, 0.005, 0.02, 0.5, 0.99, 1.0])
    fraud = np.array([False, False, False, True, True, True])
    bins = calibration_bins(probability, fraud)
    assert sum(int(b["n"]) for b in bins) == 6
    assert bins[-1]["n"] == 2
    assert bins[-1]["observedRate"] == 1.0
    assert expected_calibration_error(probability, fraud) >= 0.0


def test_cost_curve_ends_at_all_value_found_and_net_of_review_cost() -> None:
    rng = np.random.default_rng(3)
    fraud = rng.random(2000) < 0.05
    amounts = rng.uniform(500, 5000, 2000)
    curve = cost_curve(fraud + rng.random(2000) * 0.5, fraud, amounts)
    last = curve[-1]
    assert last["reviewPct"] == 100.0
    assert last["fraudValueCaughtShare"] == 1.0
    expected = RECOVERY_SHARE * float((amounts * fraud).sum()) - INVESTIGATION_COST_GBP * 2000
    assert last["netSavingGbp"] == pytest.approx(expected, abs=0.01)
    shares = [row["fraudValueCaughtShare"] for row in curve]
    assert shares == sorted(shares)


def test_conformal_summary_and_class_coverage() -> None:
    probability = np.array([0.99, 0.98, 0.02, 0.01, 0.5, 0.5])
    fraud = np.array([True, False, False, False, True, False])
    summary = conformal_summary(probability, fraud, 0.05, 0.1)
    assert summary["flagShare"] + summary["clearShare"] + summary[
        "uncertainShare"
    ] == pytest.approx(1.0, abs=1e-5)
    assert summary["flagShare"] == pytest.approx(2 / 6, abs=1e-5)
    assert summary["coverage"] == pytest.approx(3 / 6, abs=1e-5)
    coverage = class_coverage(probability, fraud, 0.05)
    assert coverage["fraud"] == pytest.approx(0.5)
    assert coverage["honest"] == pytest.approx(0.5)


def test_flagged_share_of_an_empty_group_is_zero() -> None:
    flag = np.array([True, False, True])
    assert flagged_share(flag, np.array([True, True, False])) == 0.5
    assert flagged_share(flag, np.zeros(3, dtype=bool)) == 0.0


def test_psi_is_zero_for_the_same_sample_and_grows_with_shift() -> None:
    rng = np.random.default_rng(5)
    base = rng.normal(size=5000)
    assert psi(base, base) == pytest.approx(0.0, abs=1e-9)
    small = psi(base, rng.normal(0.1, 1.0, 5000))
    large = psi(base, rng.normal(1.5, 1.0, 5000))
    assert 0.0 <= small < 0.1 < large


def test_psi_of_a_binary_feature_compares_value_by_value() -> None:
    expected = np.r_[np.zeros(950), np.ones(50)]
    actual = np.r_[np.zeros(700), np.ones(300)]
    assert psi(expected, actual) > 0.25
    assert psi(expected, np.zeros(1000)) > 0.0
    assert psi(np.zeros(100), np.zeros(100)) == pytest.approx(0.0, abs=1e-9)


def test_drift_rows_cover_every_feature_and_the_score() -> None:
    rng = np.random.default_rng(6)
    train = rng.normal(size=(500, len(FEATURE_NAMES)))
    late = train + rng.normal(0.0, 0.05, train.shape)
    rows = drift_rows(train, late, train[:, 0], late[:, 0] + 2.0)
    names = {str(row["feature"]) for row in rows}
    assert names == {*FEATURE_NAMES, SCORE_DRIFT_NAME}
    assert rows[0]["feature"] == SCORE_DRIFT_NAME
    values = [float(row["psi"]) for row in rows]
    assert values == sorted(values, reverse=True)


def test_fairness_rows_report_each_group() -> None:
    region = np.array(["A", "A", "B", "B", "B"])
    age = np.array(["x", "y", "x", "y", "y"])
    flag = np.array([True, False, False, False, True])
    fraud = np.array([True, False, False, True, True])
    rows = fairness_rows({"region": region, "age_band": age}, flag, fraud)
    by_key = {(str(r["attribute"]), str(r["group"])): r for r in rows}
    assert len(rows) == 4
    assert by_key[("region", "A")]["flagRate"] == 0.5
    assert by_key[("region", "B")]["n"] == 3
    assert by_key[("age_band", "y")]["fraudRate"] == pytest.approx(0.666667)


def test_trap_rows_word_weak_results_plainly() -> None:
    traps = np.array(["honest_but_odd"] * 4 + ["missing_data"] * 4 + [""] * 2)
    flag = np.array([True, False, False, False, True, False, True, False, False, False])
    fraud = np.array([False] * 4 + [True, True, False, False] + [False] * 2)
    rows = {str(r["trap"]): r for r in trap_rows(traps, flag, fraud)}
    assert rows["honest_but_odd"]["flaggedShare"] == 0.25
    assert "All 1 flags are false positives" in str(rows["honest_but_odd"]["note"])
    assert "flags 1 of the 2 fraud claims and 1 honest" in str(rows["missing_data"]["note"])
    assert rows["prompt_injection"]["n"] == 0
    clean = trap_note(
        "name_collision", np.array([True, True]), np.array([False, False]), np.array([False, False])
    )
    assert "No honest claim is flagged" in clean


def test_recall_at_budget_uses_the_flag_budget() -> None:
    scores = np.arange(200, 0, -1, dtype=float)
    member = np.zeros(200, dtype=bool)
    member[:5] = True
    assert recall_at_budget(scores, member) == 1.0
    member = np.zeros(200, dtype=bool)
    member[-5:] = True
    assert recall_at_budget(scores, member) == 0.0


def test_the_review_rate_is_chosen_on_the_valid_split_only(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Valid: the five top scores are fraud, so 5% pays best. Test: every claim is fraud, so a
    choice that looked at test claims would pick 100%."""
    raw = np.concatenate([np.linspace(1.0, 0.0, 100), np.linspace(1.0, 0.0, 100)])
    fraud = np.r_[np.arange(100) < 5, np.ones(100, dtype=bool)]
    loaded = SimpleNamespace(
        frame=pl.DataFrame({"amount_claimed": np.full(200, 10_000.0)}),
        inputs=SimpleNamespace(is_fraud=fraud),
        splits=SimpleNamespace(valid=np.arange(200), fit_valid=np.arange(100)),
    )
    reports: dict[str, Any] = {}
    monkeypatch.setattr(stages_metrics, "load_all", lambda: loaded)
    monkeypatch.setattr(pl, "read_parquet", lambda _: pl.DataFrame({"raw": raw}))
    monkeypatch.setattr(stages_metrics, "update_report", reports.__setitem__)
    stages_metrics.stage_review_rate()
    assert reports["reviewRate"]["split"] == "valid"
    assert reports["reviewRate"]["chosen"] == {
        "reviewPct": 5.0,
        "fraudValueCaughtShare": 1.0,
        "netSavingGbp": 34250.0,
    }
    assert "chosen on valid: 5%" in capsys.readouterr().out
