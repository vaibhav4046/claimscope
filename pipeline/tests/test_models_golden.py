"""Golden vectors: enough of them, distinct, exactly reproducible, and clear of every edge."""

from __future__ import annotations

import json
import math

import numpy as np
import pytest
from models_fixtures import mini_bundle, mini_model

from claimscope.models.constants import SEED
from claimscope.models.golden import (
    BOUNDARY_MARGIN,
    MIN_VECTORS,
    build_golden,
    extreme_rows,
    threshold_rows,
)
from claimscope.models.reference import ReferenceModel
from claimscope.models.train import Splits


def inputs() -> tuple[ReferenceModel, np.ndarray, Splits]:
    _, _, x, _ = mini_model()
    splits = Splits(
        np.arange(0, 3000), np.arange(3000, 4500), np.arange(4500, 6000), np.arange(3000, 4500)
    )
    return ReferenceModel(mini_bundle()), x, splits


def test_the_set_has_at_least_200_distinct_vectors() -> None:
    model, x, splits = inputs()
    vectors = build_golden(model, x, splits).payload["vectors"]
    assert len(vectors) >= MIN_VECTORS
    keys = {tuple(v["features"].values()) for v in vectors}
    assert len(keys) == len(vectors)


def test_every_vector_is_exactly_what_the_reference_scorer_returns() -> None:
    model, x, splits = inputs()
    payload = build_golden(model, x, splits).payload
    assert payload["version"] == mini_bundle()["version"]
    for vector in payload["vectors"]:
        assert vector["features"].keys() == set(model.names)
        again = model.score(vector["features"]).as_json()
        assert {k: vector[k] for k in again} == again


def test_floats_survive_a_json_round_trip_exactly() -> None:
    model, x, splits = inputs()
    payload = build_golden(model, x, splits).payload
    text = json.dumps(payload, allow_nan=False)
    assert json.loads(text) == payload
    for vector in payload["vectors"]:
        assert all(math.isfinite(v) for v in vector["features"].values())
        assert math.isfinite(vector["raw"])


def test_no_vector_sits_within_the_margin_of_a_band_or_conformal_edge() -> None:
    model, x, splits = inputs()
    for vector in build_golden(model, x, splits).payload["vectors"]:
        assert model.boundary_distance(vector["probability"]) >= BOUNDARY_MARGIN


def test_threshold_rows_pair_the_threshold_with_the_next_double() -> None:
    model, x, _ = inputs()
    rows = threshold_rows(x, model, np.random.default_rng(SEED))
    assert len(rows) % 2 == 0
    for left, right in zip(rows[::2], rows[1::2], strict=True):
        changed = np.flatnonzero(left != right)
        assert len(changed) == 1
        assert right[changed[0]] == math.nextafter(left[changed[0]], math.inf)


def test_extreme_rows_cover_constant_and_out_of_range_vectors() -> None:
    _, x, _ = inputs()
    rows = extreme_rows(x)
    assert (rows[0] == 0.0).all()
    assert (rows[1] == x.min(axis=0)).all()
    assert (rows[3] == x.max(axis=0) * 1000.0).all()


def test_too_few_distinct_vectors_is_an_error() -> None:
    model, x, _ = inputs()
    tiny = Splits(np.arange(0, 3), np.arange(3, 6), np.arange(6, 9), np.arange(3, 6))
    with pytest.raises(ValueError, match="200"):
        build_golden(model, x[:9], tiny)
