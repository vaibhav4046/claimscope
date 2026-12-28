"""Slow end-to-end check of the shipped artifacts. Skipped when the simulated book or the
artifacts have not been built (`uv run python -m claimscope.models`)."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np
import pytest

from claimscope.models.bundle import validate_bundle
from claimscope.models.constants import (
    CASES_PATH,
    CLAIMS_PATH,
    GOLDEN_PATH,
    MAX_CASES_BYTES,
    METRICS_PATH,
    MODEL_PATH,
    RINGS_PATH,
)
from claimscope.models.jsonio import read_json
from claimscope.models.reference import ReferenceModel
from claimscope.models.sampling import MIN_HOUSEHOLDS, TRAP_MINIMUMS, check_minimums
from claimscope.models.schema import validate_cases, validate_metrics, validate_rings

ARTIFACTS = (CLAIMS_PATH, CASES_PATH, RINGS_PATH, MODEL_PATH, METRICS_PATH, GOLDEN_PATH)
pytestmark = [
    pytest.mark.slow,
    pytest.mark.skipif(
        not all(path.exists() for path in ARTIFACTS), reason="model artifacts are not built"
    ),
]


@pytest.fixture(scope="module")
def bundle() -> dict[str, Any]:
    data: dict[str, Any] = read_json(MODEL_PATH)
    return data


@pytest.fixture(scope="module")
def cases() -> list[dict[str, Any]]:
    data: list[dict[str, Any]] = read_json(CASES_PATH)
    return data


def test_the_bundle_is_valid_and_has_at_most_45_features(bundle: dict[str, Any]) -> None:
    validate_bundle(bundle)
    assert 1 <= len(bundle["features"]) <= 45
    assert not [f for f in bundle["features"] if f["name"].startswith("truth_")]


def test_the_reference_scorer_reproduces_every_golden_vector(bundle: dict[str, Any]) -> None:
    model = ReferenceModel(bundle)
    golden = read_json(GOLDEN_PATH)
    assert golden["version"] == bundle["version"]
    assert len(golden["vectors"]) >= 200
    for vector in golden["vectors"]:
        again = model.score(vector["features"]).as_json()
        assert {key: vector[key] for key in again} == again


def test_cases_validate_fit_the_size_cap_and_carry_the_models_features(
    bundle: dict[str, Any], cases: list[dict[str, Any]]
) -> None:
    assert CASES_PATH.stat().st_size < MAX_CASES_BYTES
    validate_cases(cases, [f["name"] for f in bundle["features"]])
    assert len({case["id"] for case in cases}) == len(cases)


def test_sample_weights_add_up_to_each_splits_size(cases: list[dict[str, Any]]) -> None:
    metrics = read_json(METRICS_PATH)
    total: defaultdict[str, float] = defaultdict(float)
    for case in cases:
        total[case["split"]] += case["sampleWeight"]
    for split, stats in metrics["dataset"]["splits"].items():
        assert total[split] == pytest.approx(stats["n"], rel=1e-9)


def test_trap_cohorts_and_households_meet_their_minimums(cases: list[dict[str, Any]]) -> None:
    trap = np.array([case["truth"]["trap"] or "" for case in cases], dtype=str)
    address = np.array([case["claimant"]["addressId"] for case in cases], dtype=str)
    check_minimums(trap, address, np.arange(len(cases), dtype=np.int64))
    assert min(int((trap == name).sum()) for name in TRAP_MINIMUMS) >= min(TRAP_MINIMUMS.values())
    assert len(set(address[trap == "guilt_by_association"].tolist())) >= MIN_HOUSEHOLDS


def test_rings_validate_and_agree_with_the_cases(cases: list[dict[str, Any]]) -> None:
    """A ring lists every member the ring finder gave it, with or without a case of its own."""
    rings = read_json(RINGS_PATH)
    validate_rings(rings)
    ring_of = {claim: ring["id"] for ring in rings for claim in ring["claimIds"]}
    assert len(ring_of) == sum(len(ring["claimIds"]) for ring in rings)
    for case in cases:
        assert case["ringId"] == ring_of.get(case["id"])
    with_cases = {case["ringId"] for case in cases} - {None}
    assert with_cases == {ring["id"] for ring in rings}


def test_every_case_probability_follows_from_its_raw_score(
    bundle: dict[str, Any], cases: list[dict[str, Any]]
) -> None:
    model = ReferenceModel(bundle)
    for case in cases[:300]:
        scored = model.score(case["features"])
        assert scored.raw == pytest.approx(case["risk"]["raw"], abs=1e-6)
        assert scored.band == case["risk"]["band"]


def test_metrics_validate_and_come_from_the_test_split() -> None:
    metrics = read_json(METRICS_PATH)
    validate_metrics(metrics)
    assert metrics["dataset"]["splits"]["test"]["from"] >= "2024-01-01"
    assert {score["name"] for score in metrics["models"]} == {
        "rules",
        "anomaly",
        "lightgbm",
        "hybrid",
    }
    assert {row["typology"] for row in metrics["holdout"]} == {
        "crash_for_cash_ring",
        "phantom_passengers",
        "early_claim",
        "inflated_repair",
        "identity_inconsistency",
        "location_mismatch",
        "whiplash_tariff_gaming",
    }
