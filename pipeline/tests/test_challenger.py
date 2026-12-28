"""The PyTorch challenger: scaling, training, the paired bootstrap and the leakage checks, on
small made-up data. CI sets REQUIRE_TORCH=1 so a missing PyTorch fails instead of skipping."""

from __future__ import annotations

import os
from datetime import date
from typing import Any

import numpy as np
import polars as pl
import pytest
from models_fixtures import SCHEMA, claim

if not os.environ.get("REQUIRE_TORCH"):
    pytest.importorskip("torch")

from claimscope.challenger import leakage
from claimscope.challenger.__main__ import compare, verdict
from claimscope.challenger.bootstrap import bootstrap, cluster_rows, resample
from claimscope.challenger.network import Scaler, fit_network
from claimscope.models.train import split_rows

SPLIT_STARTS = {"train": date(2022, 1, 1), "valid": date(2023, 7, 1), "test": date(2024, 1, 1)}


def separable(rows: int, seed: int) -> tuple[np.ndarray[Any, Any], np.ndarray[Any, Any]]:
    rng = np.random.default_rng(seed)
    labels = rng.random(rows) < 0.2
    x = rng.normal(size=(rows, 4))
    x[:, 0] += 3.0 * labels
    return x, labels


def test_the_scaler_is_fitted_on_train_only() -> None:
    train = np.array([[0.0, 5.0], [2.0, 5.0]])
    scaler = Scaler.fit(train)
    scaled = scaler.transform(train).numpy()
    assert scaled[:, 0].mean() == pytest.approx(0.0, abs=1e-6)
    assert scaled[:, 1].tolist() == [0.0, 0.0]  # a constant column is centred, not divided by 0
    before = scaler.mean.copy()
    scaler.transform(train * 100)
    assert np.array_equal(scaler.mean, before)


@pytest.mark.parametrize(
    "bad",
    [np.ones((2, 3)), np.ones(4), np.array([[np.nan, 1.0]]), np.array([[np.inf, 1.0]])],
)
def test_the_scaler_refuses_wrong_shapes_and_non_finite_values(bad: np.ndarray[Any, Any]) -> None:
    with pytest.raises(ValueError, match="features"):
        Scaler.fit(np.ones((3, 2))).transform(bad)


def test_training_learns_a_planted_signal_and_repeats_exactly() -> None:
    x, y = separable(6000, 1)
    xv, yv = separable(1000, 2)
    first = fit_network(x, y, xv, yv, seed=7, max_epochs=40)
    again = fit_network(x, y, xv, yv, seed=7, max_epochs=40)
    assert first.valid_pr_auc > 0.7
    assert np.array_equal(first.logits(xv), again.logits(xv))


@pytest.mark.parametrize("split", ["train", "valid"])
def test_training_refuses_a_split_with_one_class(split: str) -> None:
    x, y = separable(100, 3)
    only_honest = np.zeros(100, dtype=bool)
    labels = {"train": (only_honest, y), "valid": (y, only_honest)}[split]
    with pytest.raises(ValueError, match=split):
        fit_network(x, labels[0], x, labels[1], seed=1, max_epochs=1)


def test_resampling_keeps_every_cluster_whole() -> None:
    clusters = np.array(["b", "a", "b", "c", "a", "b"])
    rows = resample(*cluster_rows(clusters), np.random.default_rng(0))
    for name in set(clusters[rows]):
        members = np.flatnonzero(clusters == name)
        counts = [int((rows == member).sum()) for member in members]
        assert len(set(counts)) == 1
        assert counts[0] >= 1


def test_identical_models_have_a_zero_paired_difference() -> None:
    x, y = separable(400, 4)
    clusters = np.arange(400).astype(str)
    result = bootstrap({"a": x[:, 0], "b": x[:, 0]}, y, clusters, pair=("a", "b"), draws=50, seed=1)
    assert result["difference"]["prAuc"] == {"value": 0.0, "low": 0.0, "high": 0.0}  # type: ignore[index]
    block = result["models"]["a"]["prAuc"]  # type: ignore[index]
    assert block["low"] <= block["value"] <= block["high"]


@pytest.mark.parametrize(
    ("scores", "labels", "draws", "message"),
    [
        (np.ones(3), np.array([True, False]), 5, "same length"),
        (np.ones(2), np.array([True, True]), 5, "both fraud and honest"),
        (np.ones(2), np.array([True, False]), 0, "at least 1"),
    ],
)
def test_the_bootstrap_refuses_bad_input(
    scores: np.ndarray[Any, Any], labels: np.ndarray[Any, Any], draws: int, message: str
) -> None:
    clusters = np.arange(len(labels)).astype(str)
    with pytest.raises(ValueError, match=message):
        bootstrap(
            {"a": scores, "b": scores}, labels, clusters, pair=("a", "b"), draws=draws, seed=1
        )


@pytest.mark.parametrize(
    ("low", "high", "expected"),
    [(0.01, 0.02, "scores higher"), (-0.02, -0.01, "loses"), (-0.01, 0.01, "No clear")],
)
def test_the_verdict_needs_the_whole_interval(low: float, high: float, expected: str) -> None:
    assert expected in verdict({"low": low, "high": high})


def book(per_split: int = 300) -> pl.DataFrame:
    rows = []
    index = 0
    for split, start in SPLIT_STARTS.items():
        for offset in range(per_split):
            fraud = offset % 10 == 0
            rows.append(
                claim(
                    index,
                    split=split,
                    loss_date=start,
                    truth_is_fraud=fraud,
                    phone_id="TEL-SHARED" if fraud else f"TEL-{index}",
                    narrative=f"account {index}",
                )
            )
            index += 1
    return pl.DataFrame(rows, schema=SCHEMA).with_columns(
        pl.lit(None, dtype=pl.String).alias("truth_ring_id")
    )


def test_leakage_checks_pass_on_dated_splits_and_count_shared_entities() -> None:
    frame = book()
    assert all(leakage.hard_checks(frame, ["amount_claimed"]).values())
    found = leakage.findings(frame)
    assert found["testFraudSharingAnEntityWithTrainFraud"] == 1.0
    assert found["testHonestSharingAnEntityWithTrainFraud"] == 0.0


def test_leakage_checks_fail_on_a_truth_feature_or_overlapping_dates() -> None:
    frame = book(20)
    assert not leakage.hard_checks(frame, ["truth_is_fraud"])["noTruthColumnIsAFeature"]
    mixed = frame.with_columns(pl.lit(date(2023, 1, 1)).alias("loss_date"))
    assert not leakage.hard_checks(mixed, [])["splitsAreOrderedByLossDate"]


def test_the_comparison_runs_end_to_end_and_says_the_data_is_simulated() -> None:
    frame = book()
    labels = frame["truth_is_fraud"].to_numpy()
    rng = np.random.default_rng(5)
    x = rng.normal(size=(frame.height, 45))
    x[:, 0] += 2.0 * labels
    scores = pl.DataFrame({"claim_id": frame["claim_id"], "raw": 3.0 * x[:, 0]})
    report = compare(frame, x, labels, split_rows(frame), scores, draws=20)
    assert report["dataIsSimulated"] is True
    assert set(report["test"]["models"]) == {"pytorch", "lightgbm"}
    assert report["split"]["test"] == {"claims": 300, "fraud": 30}
    with pytest.raises(ValueError, match="do not match"):
        compare(frame, x, labels, split_rows(frame), scores.reverse(), draws=5)


def test_leakage_checks_fail_when_a_fit_reads_a_claim_reported_in_the_test_period() -> None:
    frame = book(20)
    test_start = frame.filter(pl.col("split") == "test")["loss_date"].min()
    on_time = frame.with_columns(pl.col("loss_date").alias("reported_date"))
    rows = np.flatnonzero(on_time["split"].to_numpy() != "test")
    assert leakage.hard_checks(on_time, [], fit_rows=rows)["noFitClaimReportedInTheTestPeriod"]
    late = on_time.with_columns(pl.lit(test_start).alias("reported_date"))
    assert not leakage.hard_checks(late, [], fit_rows=rows)["noFitClaimReportedInTheTestPeriod"]


def test_the_comparison_ignores_the_labels_of_late_reports() -> None:
    frame = book()
    test_start = frame.filter(pl.col("split") == "test")["loss_date"].min()
    valid = np.flatnonzero(frame["split"].to_numpy() == "valid")
    late = np.zeros(frame.height, dtype=bool)
    late[valid[:7]] = True
    frame = frame.with_columns(
        pl.when(pl.Series(late))
        .then(pl.lit(test_start))
        .otherwise(pl.col("loss_date"))
        .alias("reported_date")
    )
    labels = frame["truth_is_fraud"].to_numpy()
    flipped = labels.copy()
    flipped[late] = ~flipped[late]
    x = np.random.default_rng(5).normal(size=(frame.height, 45))
    x[:, 0] += 2.0 * labels
    scores = pl.DataFrame({"claim_id": frame["claim_id"], "raw": 3.0 * x[:, 0]})
    splits = split_rows(frame)
    first = compare(frame, x, labels, splits, scores, draws=5)
    second = compare(frame, x, flipped, splits, scores, draws=5)
    for block in ("network", "calibrationOnTest"):
        assert first[block] == second[block]
    assert first["split"]["validUsedForFitting"]["claims"] == len(valid) - 7


def test_the_report_shows_how_far_the_training_seed_moves_the_network() -> None:
    frame = book()
    labels = frame["truth_is_fraud"].to_numpy()
    x = np.random.default_rng(5).normal(size=(frame.height, 45))
    x[:, 0] += 2.0 * labels
    scores = pl.DataFrame({"claim_id": frame["claim_id"], "raw": 3.0 * x[:, 0]})
    report = compare(frame, x, labels, split_rows(frame), scores, draws=5, seeds=3)
    spread = report["seedSpread"]
    assert len(set(spread["seeds"])) == 3
    assert len(spread["testPrAuc"]) == 3
    # The first run is the one the rest of the report describes.
    assert spread["testPrAuc"][0] == report["test"]["models"]["pytorch"]["prAuc"]["value"]
    assert spread["min"] == min(spread["testPrAuc"])
    assert spread["max"] == max(spread["testPrAuc"])
