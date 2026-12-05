"""Export of the trained LightGBM booster as a ModelBundle (web/lib/contracts/model.ts).

LightGBM's own dump is nested and carries training statistics that are not the contract's. This
module flattens each tree into the contract's arrays, recomputes every internal node's value as
the count-weighted mean of the leaf values beneath it (the mean raw output of the training rows
that reach the node), and checks every structural rule the TypeScript loader enforces, so a bad
bundle fails here, in the build, and not in a reviewer's browser.

raw = the sum of the leaf values reached, which is LightGBM's raw_score.
bias = the sum over trees of the root internalValue, so bias + sum(contributions) = raw.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

import lightgbm as lgb

from claimscope.models.calibration import Calibration
from claimscope.models.constants import TRAINED_AT
from claimscope.models.features import FEATURE_NAMES, feature_specs

JsonDict = dict[str, Any]
BIAS_TOLERANCE = 1e-9
VERSION_PREFIX = "claimscope-lgbm-"
VERSION_DIGITS = 10


class BundleError(ValueError):
    """The bundle breaks a rule of the contract."""


@dataclass(frozen=True)
class Tree:
    """One flattened tree. A child >= 0 is an internal node, a child < 0 is leaf ~child."""

    split_feature: tuple[int, ...]
    threshold: tuple[float, ...]
    left_child: tuple[int, ...]
    right_child: tuple[int, ...]
    internal_value: tuple[float, ...]
    leaf_value: tuple[float, ...]

    @property
    def root_value(self) -> float:
        return self.internal_value[0] if self.split_feature else self.leaf_value[0]

    def shifted(self, constant: float) -> Tree:
        """Every output moves by `constant`: raw gains it, attributions do not change."""
        return Tree(
            self.split_feature,
            self.threshold,
            self.left_child,
            self.right_child,
            tuple(v + constant for v in self.internal_value),
            tuple(v + constant for v in self.leaf_value),
        )

    def as_json(self) -> JsonDict:
        return {
            "splitFeature": list(self.split_feature),
            "threshold": list(self.threshold),
            "leftChild": list(self.left_child),
            "rightChild": list(self.right_child),
            "internalValue": list(self.internal_value),
            "leafValue": list(self.leaf_value),
        }

    @staticmethod
    def from_json(data: JsonDict) -> Tree:
        return Tree(
            tuple(int(v) for v in data["splitFeature"]),
            tuple(float(v) for v in data["threshold"]),
            tuple(int(v) for v in data["leftChild"]),
            tuple(int(v) for v in data["rightChild"]),
            tuple(float(v) for v in data["internalValue"]),
            tuple(float(v) for v in data["leafValue"]),
        )


class _Flattener:
    """Depth-first walk of one LightGBM tree. Internal nodes are numbered in pre-order, so the
    root is node 0, and leaves left to right."""

    def __init__(self) -> None:
        self.split_feature: list[int] = []
        self.threshold: list[float] = []
        self.left_child: list[int] = []
        self.right_child: list[int] = []
        self.internal_value: list[float] = []
        self.leaf_value: list[float] = []

    def add(self, node: JsonDict) -> tuple[int, float, float]:
        """Returns the child reference of the node plus the sum and count of leaf outputs below."""
        if "split_feature" not in node:
            return self._add_leaf(node)
        _check_split(node)
        index = len(self.split_feature)
        self.split_feature.append(int(node["split_feature"]))
        self.threshold.append(float(node["threshold"]))
        for column in (self.left_child, self.right_child, self.internal_value):
            column.append(0)
        left, left_sum, left_count = self.add(node["left_child"])
        right, right_sum, right_count = self.add(node["right_child"])
        self.left_child[index], self.right_child[index] = left, right
        total, count = left_sum + right_sum, left_count + right_count
        self.internal_value[index] = total / count
        return index, total, count

    def _add_leaf(self, node: JsonDict) -> tuple[int, float, float]:
        count = float(node["leaf_count"])
        if not count > 0:
            raise BundleError("a leaf holds no training rows, so the node means are undefined")
        value = float(node["leaf_value"])
        self.leaf_value.append(value)
        return ~(len(self.leaf_value) - 1), value * count, count

    def tree(self) -> Tree:
        return Tree(
            tuple(self.split_feature),
            tuple(self.threshold),
            tuple(self.left_child),
            tuple(self.right_child),
            tuple(self.internal_value),
            tuple(self.leaf_value),
        )


def _check_split(node: JsonDict) -> None:
    """The scorer routes with x <= threshold and has no missing-value path."""
    if node.get("decision_type") != "<=":
        raise BundleError(f"unsupported split type {node.get('decision_type')!r}")
    if node.get("missing_type") != "None":
        raise BundleError(f"split routes missing values ({node.get('missing_type')!r})")


def flatten_tree(structure: JsonDict) -> Tree:
    """One entry of LightGBM's dump_model()['tree_info'][i]['tree_structure']."""
    if "split_feature" not in structure:
        return Tree((), (), (), (), (), (float(structure["leaf_value"]),))
    walker = _Flattener()
    walker.add(structure)
    return walker.tree()


def fold_constant_trees(trees: Sequence[Tree]) -> list[Tree]:
    """Trees that never split add the same amount to every claim. Their outputs are added to
    every leaf and internal value of the first tree that splits, which leaves raw and every
    attribution unchanged and keeps the bundle free of splitless trees."""
    constant = sum(tree.leaf_value[0] for tree in trees if not tree.split_feature)
    splits = [tree for tree in trees if tree.split_feature]
    if not splits:
        raise BundleError("the model has no split at all")
    return [splits[0].shifted(constant), *splits[1:]]


class _Walk:
    """Depth-first walk of one tree that records every node and leaf it reaches."""

    def __init__(self, tree: Tree, where: str) -> None:
        self.tree, self.where = tree, where
        self.nodes: set[int] = {0}
        self.leaves: set[int] = set()
        self.pending: list[int] = [0]

    def visit(self, child: int) -> None:
        tree, where = self.tree, self.where
        if child >= 0:
            if child >= len(tree.split_feature) or child in self.nodes:
                raise BundleError(
                    f"{where}: internal node {child} is out of range or reached twice"
                )
            self.nodes.add(child)
            self.pending.append(child)
            return
        leaf = ~child
        if leaf >= len(tree.leaf_value) or leaf in self.leaves:
            raise BundleError(f"{where}: leaf {leaf} is out of range or reached twice")
        self.leaves.add(leaf)


def check_tree(tree: Tree, feature_count: int, where: str) -> None:
    """Array lengths agree and a walk from node 0 reaches every node and leaf exactly once."""
    nodes = len(tree.split_feature)
    if nodes == 0:
        raise BundleError(f"{where} has no split; fold single-leaf trees into tree 0")
    sized = (tree.threshold, tree.left_child, tree.right_child, tree.internal_value)
    if any(len(column) != nodes for column in sized):
        raise BundleError(f"{where}: node arrays differ in length")
    if len(tree.leaf_value) != nodes + 1:
        raise BundleError(f"{where}: {nodes} internal nodes need {nodes + 1} leaves")
    walk = _Walk(tree, where)
    while walk.pending:
        node = walk.pending.pop()
        if not 0 <= tree.split_feature[node] < feature_count:
            raise BundleError(f"{where}: node {node} splits on an unknown feature")
        walk.visit(tree.left_child[node])
        walk.visit(tree.right_child[node])
    if len(walk.nodes) != nodes or len(walk.leaves) != len(tree.leaf_value):
        raise BundleError(f"{where}: some nodes cannot be reached from node 0")


def check_bias(trees: Sequence[Tree], bias: float) -> None:
    expected = sum(tree.root_value for tree in trees)
    if abs(expected - bias) > BIAS_TOLERANCE * max(1.0, abs(expected)):
        raise BundleError(f"bias is {bias} but the tree root values sum to {expected}")


def check_calibration(x: Sequence[float], y: Sequence[float]) -> None:
    if len(x) != len(y) or len(x) < 2:
        raise BundleError("calibration needs at least two knots and one y per x")
    if any(not 0.0 <= v <= 1.0 for v in (*x, *y)):
        raise BundleError("calibration values must lie in [0, 1]")
    if any(b <= a for a, b in pairwise(x)):
        raise BundleError("calibration x must be strictly ascending")
    if any(b < a for a, b in pairwise(y)):
        raise BundleError("calibration y must be non-decreasing")


def check_bands(bands: JsonDict) -> None:
    cuts = [bands["medium"], bands["high"], bands["critical"]]
    if any(not 0.0 <= v <= 1.0 for v in cuts):
        raise BundleError("band cut points must lie in [0, 1]")
    if not cuts[0] < cuts[1] < cuts[2]:
        raise BundleError("band cut points must be strictly ascending")


def validate_bundle(bundle: JsonDict) -> None:
    """Every rule of the contract and of the TypeScript loader. Raises BundleError."""
    names = [feature["name"] for feature in bundle["features"]]
    if len(set(names)) != len(names):
        raise BundleError("duplicate feature name")
    trees = [Tree.from_json(data) for data in bundle["trees"]]
    if not trees:
        raise BundleError("a bundle needs at least one tree")
    for index, tree in enumerate(trees):
        check_tree(tree, len(names), f"tree {index}")
    check_bias(trees, float(bundle["bias"]))
    check_calibration(bundle["calibration"]["x"], bundle["calibration"]["y"])
    check_bands(bundle["bands"])
    conformal = bundle["conformal"]
    if not (0.0 <= conformal["alpha"] <= 1.0 and 0.0 <= conformal["qhat"] <= 1.0):
        raise BundleError("conformal alpha and qhat must lie in [0, 1]")
    json.dumps(bundle, allow_nan=False)


def _version(body: JsonDict) -> str:
    digest = hashlib.sha256(json.dumps(body, sort_keys=True, allow_nan=False).encode()).hexdigest()
    return f"{VERSION_PREFIX}{digest[:VERSION_DIGITS]}"


def build_bundle(booster: lgb.Booster, calibration: Calibration) -> JsonDict:
    """The deployed model as the JSON the web app loads. The version is a hash of the content."""
    if booster.feature_name() != list(FEATURE_NAMES):
        raise BundleError("the booster was not trained on the registry's features in order")
    infos = booster.dump_model()["tree_info"]
    trees = fold_constant_trees([flatten_tree(info["tree_structure"]) for info in infos])
    body: JsonDict = {
        "trainedAt": TRAINED_AT,
        "features": feature_specs(),
        "trees": [tree.as_json() for tree in trees],
        "bias": sum(tree.root_value for tree in trees),
        "calibration": {
            "x": [float(v) for v in calibration.calibrator.x],
            "y": [float(v) for v in calibration.calibrator.y],
        },
        "bands": {name: float(value) for name, value in calibration.cuts.items()},
        "conformal": {"alpha": float(calibration.alpha), "qhat": float(calibration.qhat)},
    }
    bundle = {"version": _version(body), **body}
    validate_bundle(bundle)
    return bundle
