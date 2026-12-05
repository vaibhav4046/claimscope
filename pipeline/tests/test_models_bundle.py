"""Model export: every structural rule of the bundle, and the reference scorer against LightGBM."""

from __future__ import annotations

import copy
import itertools
import json
from pathlib import Path
from typing import Any

import lightgbm as lgb
import numpy as np
import pytest
from models_fixtures import mini_bundle, mini_model

from claimscope.models.bundle import (
    BundleError,
    Tree,
    check_bands,
    check_bias,
    check_calibration,
    check_tree,
    flatten_tree,
    fold_constant_trees,
    validate_bundle,
)
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.reference import NEGLIGIBLE_CONTRIBUTION, ReferenceModel
from claimscope.models.train import kept_rounds

TOLERANCE = 1e-9
ROWS = 3000


def fresh() -> dict[str, Any]:
    return copy.deepcopy(mini_bundle())


def stump(left: float, right: float, feature: int = 0, threshold: float = 0.0) -> Tree:
    return Tree((feature,), (threshold,), (-1,), (-2,), ((left + right) / 2,), (left, right))


def test_exported_bundle_is_valid_and_json_clean() -> None:
    bundle = fresh()
    validate_bundle(bundle)
    assert json.loads(json.dumps(bundle, allow_nan=False)) == bundle
    assert [f["name"] for f in bundle["features"]] == list(FEATURE_NAMES)


def test_every_tree_is_a_proper_binary_tree() -> None:
    for index, data in enumerate(mini_bundle()["trees"]):
        tree = Tree.from_json(data)
        check_tree(tree, len(FEATURE_NAMES), f"tree {index}")
        assert len(tree.leaf_value) == len(tree.split_feature) + 1
        children = [*tree.left_child, *tree.right_child]
        internal = sorted(c for c in children if c >= 0)
        leaves = sorted(~c for c in children if c < 0)
        assert internal == list(range(1, len(tree.split_feature)))
        assert leaves == list(range(len(tree.leaf_value)))


def test_shared_subtree_is_rejected() -> None:
    tree = Tree.from_json(fresh()["trees"][0])
    shared = Tree(
        tree.split_feature,
        tree.threshold,
        tree.left_child,
        (tree.left_child[0], *tree.right_child[1:]),
        tree.internal_value,
        tree.leaf_value,
    )
    with pytest.raises(BundleError, match="reached twice"):
        check_tree(shared, len(FEATURE_NAMES), "tree")


def test_orphan_and_out_of_range_nodes_are_rejected() -> None:
    tree = Tree((0, 0), (0.0, 1.0), (-1, -2), (-3, -3), (0.0, 0.0), (0.1, 0.2, 0.3))
    with pytest.raises(BundleError, match=r"reached twice|cannot be reached"):
        check_tree(tree, 2, "tree")
    bad_feature = stump(0.0, 1.0, feature=99)
    with pytest.raises(BundleError, match="unknown feature"):
        check_tree(bad_feature, 5, "tree")
    wrong_leaves = Tree((0,), (0.0,), (-1,), (-2,), (0.0,), (0.0,))
    with pytest.raises(BundleError, match="need 2 leaves"):
        check_tree(wrong_leaves, 5, "tree")


def test_bias_is_the_sum_of_root_values() -> None:
    bundle = fresh()
    trees = [Tree.from_json(t) for t in bundle["trees"]]
    assert abs(bundle["bias"] - sum(t.internal_value[0] for t in trees)) <= TOLERANCE
    check_bias(trees, bundle["bias"])
    with pytest.raises(BundleError, match="bias"):
        check_bias(trees, bundle["bias"] + 1e-6)
    bundle["bias"] += 1.0
    with pytest.raises(BundleError, match="bias"):
        validate_bundle(bundle)


def test_calibration_rules() -> None:
    bundle = fresh()
    x, y = bundle["calibration"]["x"], bundle["calibration"]["y"]
    assert len(x) == len(y) >= 2
    assert all(b > a for a, b in itertools.pairwise(x))
    assert all(b >= a for a, b in itertools.pairwise(y))
    check_calibration(x, y)
    with pytest.raises(BundleError, match="strictly ascending"):
        check_calibration([0.1, 0.1, 0.5], [0.1, 0.2, 0.3])
    with pytest.raises(BundleError, match="non-decreasing"):
        check_calibration([0.1, 0.2, 0.5], [0.3, 0.2, 0.4])
    with pytest.raises(BundleError, match="at least two"):
        check_calibration([0.5], [0.5])
    with pytest.raises(BundleError, match="one y per x"):
        check_calibration([0.1, 0.5], [0.5])
    with pytest.raises(BundleError, match=r"\[0, 1\]"):
        check_calibration([0.1, 1.5], [0.1, 0.5])


def test_band_cuts_ascend_inside_the_unit_interval() -> None:
    bands = fresh()["bands"]
    assert 0.0 <= bands["medium"] < bands["high"] < bands["critical"] <= 1.0
    check_bands(bands)
    with pytest.raises(BundleError, match="strictly ascending"):
        check_bands({"medium": 0.5, "high": 0.5, "critical": 0.9})
    with pytest.raises(BundleError, match=r"\[0, 1\]"):
        check_bands({"medium": 0.5, "high": 0.7, "critical": 1.2})


def test_splitless_trees_are_folded_into_the_first_tree() -> None:
    constant = Tree((), (), (), (), (), (0.25,))
    first, second = stump(-1.0, 1.0), stump(-0.5, 0.5, feature=1)
    folded = fold_constant_trees([constant, first, second, constant])
    assert len(folded) == 2
    assert folded[0].leaf_value == (-0.5, 1.5)
    assert folded[0].internal_value == (0.5,)
    assert folded[1] == second
    with pytest.raises(BundleError, match="fold single-leaf"):
        check_tree(constant, 5, "tree")
    with pytest.raises(BundleError, match="no split"):
        fold_constant_trees([constant])


def test_folding_keeps_raw_and_contributions() -> None:
    bundle = fresh()
    base = [Tree.from_json(t) for t in bundle["trees"]]
    shifted = [base[0].shifted(0.3), *base[1:]]
    assert shifted[0].root_value == pytest.approx(base[0].root_value + 0.3)
    again = copy.deepcopy(bundle)
    again["trees"] = [t.as_json() for t in shifted]
    again["bias"] = bundle["bias"] + 0.3
    original, moved = ReferenceModel(bundle), ReferenceModel(again)
    _, _, x, _ = mini_model()
    row = x[0].tolist()
    a, b = original.score_vector(row), moved.score_vector(row)
    assert b.raw == pytest.approx(a.raw + 0.3, abs=TOLERANCE)
    assert [c.feature for c in b.contributions] == [c.feature for c in a.contributions]
    assert [c.contribution for c in b.contributions] == pytest.approx(
        [c.contribution for c in a.contributions], abs=TOLERANCE
    )


def test_flatten_numbers_nodes_and_weights_internal_values_by_row_count() -> None:
    structure = {
        "split_feature": 2,
        "threshold": 0.5,
        "decision_type": "<=",
        "missing_type": "None",
        "left_child": {"leaf_value": -1.0, "leaf_count": 30},
        "right_child": {
            "split_feature": 1,
            "threshold": 3.0,
            "decision_type": "<=",
            "missing_type": "None",
            "left_child": {"leaf_value": 2.0, "leaf_count": 10},
            "right_child": {"leaf_value": 4.0, "leaf_count": 10},
        },
    }
    tree = flatten_tree(structure)
    assert tree.split_feature == (2, 1)
    assert tree.left_child == (-1, -2)
    assert tree.right_child == (1, -3)
    assert tree.internal_value[1] == pytest.approx(3.0)
    assert tree.internal_value[0] == pytest.approx((-30.0 + 20.0 + 40.0) / 50.0)


def test_unsupported_splits_are_refused() -> None:
    leaf = {"leaf_value": 0.0, "leaf_count": 5}
    base = {"split_feature": 0, "threshold": 1.0, "left_child": leaf, "right_child": leaf}
    with pytest.raises(BundleError, match="split type"):
        flatten_tree({**base, "decision_type": "==", "missing_type": "None"})
    with pytest.raises(BundleError, match="missing values"):
        flatten_tree({**base, "decision_type": "<=", "missing_type": "NaN"})
    with pytest.raises(BundleError, match="no training rows"):
        flatten_tree(
            {
                **base,
                "decision_type": "<=",
                "missing_type": "None",
                "left_child": {"leaf_value": 1.0, "leaf_count": 0},
            }
        )


def test_reference_raw_equals_lightgbm_raw_on_thousands_of_rows() -> None:
    booster, _, x, _ = mini_model()
    model = ReferenceModel(mini_bundle())
    rows = x[:ROWS]
    expected = np.asarray(booster.predict(rows, raw_score=True))
    got = np.array([model.raw(r.tolist()) for r in rows])
    assert np.abs(got - expected).max() <= TOLERANCE


def test_bias_plus_contributions_equals_raw() -> None:
    model = ReferenceModel(mini_bundle())
    _, _, x, _ = mini_model()
    for row in x[:400]:
        scored = model.score_vector(row.tolist())
        total = sum(c.contribution for c in scored.contributions)
        assert abs(model.bias + total - scored.raw) <= TOLERANCE


def test_contributions_are_sorted_and_drop_negligible_features() -> None:
    model = ReferenceModel(mini_bundle())
    _, _, x, _ = mini_model()
    for row in x[:200]:
        scored = model.score_vector(row.tolist())
        keys = [(-abs(c.contribution), c.feature) for c in scored.contributions]
        assert keys == sorted(keys)
        assert all(abs(c.contribution) >= NEGLIGIBLE_CONTRIBUTION for c in scored.contributions)
        assert [c.value for c in scored.contributions] == [
            row[FEATURE_NAMES.index(c.feature)] for c in scored.contributions
        ]


def test_reference_scoring_rules() -> None:
    model = ReferenceModel(mini_bundle())
    _, _, x, _ = mini_model()
    scored = model.score_vector(x[0].tolist())
    assert 0.0 <= scored.probability <= 1.0
    assert scored.band in {"low", "medium", "high", "critical"}
    assert scored.conformal in {"flag", "clear", "uncertain"}
    assert model.band(1.0) == "critical"
    assert model.band(0.0) == "low"
    assert model.conformal(0.0) == "clear"
    assert model.conformal(1.0) == "flag"
    assert model.conformal(0.5) == "uncertain"
    features = dict(zip(FEATURE_NAMES, x[0].tolist(), strict=True))
    assert model.score(features) == scored
    with pytest.raises(ValueError, match="invalid feature vector"):
        model.score({**features, "extra": 1.0})
    with pytest.raises(ValueError, match="invalid feature vector"):
        model.score({k: v for k, v in features.items() if k != FEATURE_NAMES[0]})
    with pytest.raises(ValueError, match="invalid feature vector"):
        model.score({**features, FEATURE_NAMES[0]: float("nan")})


def test_kept_rounds_is_the_tree_count_before_and_after_a_reload(tmp_path: Path) -> None:
    booster, _, x, _ = mini_model()
    assert kept_rounds(booster) == booster.num_trees() == 60
    path = tmp_path / "model.txt"
    booster.save_model(str(path))
    reloaded = lgb.Booster(model_file=str(path))
    assert reloaded.best_iteration == -1
    assert kept_rounds(reloaded) == 60
    rows = x[:50]
    again = np.asarray(reloaded.predict(rows, raw_score=True))
    before = np.asarray(booster.predict(rows, raw_score=True))
    assert np.abs(again - before).max() == 0.0
