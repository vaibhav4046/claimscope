"""Pure-Python reference scorer: the specification the TypeScript scorer must reproduce.

It reads only the exported bundle (no numpy, no LightGBM), so a test that compares it with the
booster checks the export, and the golden vectors it writes check the TypeScript scorer.

Scoring spec, identical on both sides:
- raw is the sum over trees of the leaf reached. Go left when x[feature] <= threshold.
- Contribution (Saabas): at internal node i splitting on f, the step adds value(child) minus
  internalValue[i] to f, where value(child) is internalValue[child] for an internal child and
  leafValue[~child] for a leaf. Steps are summed per feature over all trees. Only features whose
  summed contribution reaches 1e-12 in absolute value are listed, ordered by absolute
  contribution, descending, ties by feature name.
- p0 = 1 / (1 + exp(-raw)). The calibrated probability is the piecewise-linear interpolation of
  calibration.y over calibration.x at p0, held flat outside both ends.
- Band: critical if p >= bands.critical, else high if p >= bands.high, else medium if
  p >= bands.medium, else low.
- Conformal: includesFraud = (1 - p) <= qhat, includesHonest = p <= qhat; flag if only fraud,
  clear if only honest, else uncertain.
"""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from claimscope.models.bundle import JsonDict, Tree, validate_bundle

NEGLIGIBLE_CONTRIBUTION = 1e-12


@dataclass(frozen=True)
class Contribution:
    feature: str
    value: float
    contribution: float

    def as_json(self) -> JsonDict:
        return {"feature": self.feature, "value": self.value, "contribution": self.contribution}


@dataclass(frozen=True)
class Scored:
    raw: float
    probability: float
    band: str
    conformal: str
    contributions: tuple[Contribution, ...]

    def as_json(self) -> JsonDict:
        return {
            "raw": self.raw,
            "probability": self.probability,
            "band": self.band,
            "conformal": self.conformal,
            "contributions": [c.as_json() for c in self.contributions],
        }


def sigmoid(raw: float) -> float:
    """Never exponentiates a large positive number."""
    if raw >= 0:
        return 1.0 / (1.0 + math.exp(-raw))
    e = math.exp(raw)
    return e / (1.0 + e)


def interpolate(x: Sequence[float], y: Sequence[float], p: float) -> float:
    if p <= x[0]:
        return y[0]
    if p >= x[-1]:
        return y[-1]
    lo = bisect_right(x, p) - 1
    return y[lo] + ((p - x[lo]) / (x[lo + 1] - x[lo])) * (y[lo + 1] - y[lo])


def walk_tree(tree: Tree, x: Sequence[float], parts: list[float]) -> float:
    """Walk one tree, add each step's attribution to parts, return the leaf value reached."""
    node = 0
    while True:
        feature = tree.split_feature[node]
        here = tree.internal_value[node]
        if x[feature] <= tree.threshold[node]:
            child = tree.left_child[node]
        else:
            child = tree.right_child[node]
        if child >= 0:
            parts[feature] += tree.internal_value[child] - here
            node = child
        else:
            leaf = tree.leaf_value[~child]
            parts[feature] += leaf - here
            return leaf


class ReferenceModel:
    """A validated bundle, ready to score."""

    def __init__(self, bundle: JsonDict) -> None:
        validate_bundle(bundle)
        self.version: str = bundle["version"]
        self.names: tuple[str, ...] = tuple(f["name"] for f in bundle["features"])
        self.trees = tuple(Tree.from_json(data) for data in bundle["trees"])
        self.bias: float = bundle["bias"]
        self._x: tuple[float, ...] = tuple(bundle["calibration"]["x"])
        self._y: tuple[float, ...] = tuple(bundle["calibration"]["y"])
        self._bands: Mapping[str, float] = bundle["bands"]
        self._qhat: float = bundle["conformal"]["qhat"]

    def raw(self, x: Sequence[float]) -> float:
        """The raw score alone, for comparisons over many rows."""
        parts = [0.0] * len(self.names)
        total = 0.0
        for tree in self.trees:
            total += walk_tree(tree, x, parts)
        return total

    def score_vector(self, x: Sequence[float]) -> Scored:
        """x is in the bundle's feature order."""
        parts = [0.0] * len(self.names)
        raw = 0.0
        for tree in self.trees:
            raw += walk_tree(tree, x, parts)
        probability = interpolate(self._x, self._y, sigmoid(raw))
        found = [
            Contribution(name, x[i], parts[i])
            for i, name in enumerate(self.names)
            if abs(parts[i]) >= NEGLIGIBLE_CONTRIBUTION
        ]
        found.sort(key=lambda c: (-abs(c.contribution), c.feature))
        return Scored(
            raw, probability, self.band(probability), self.conformal(probability), tuple(found)
        )

    def score(self, features: Mapping[str, float]) -> Scored:
        """features must hold exactly the model's features, all finite."""
        unknown = sorted(set(features) - set(self.names))
        missing = [name for name in self.names if name not in features]
        bad = [n for n in self.names if n in features and not math.isfinite(features[n])]
        if unknown or missing or bad:
            raise ValueError(
                f"invalid feature vector: unknown {unknown}, missing {missing}, bad {bad}"
            )
        return self.score_vector([float(features[name]) for name in self.names])

    def boundary_distance(self, probability: float) -> float:
        """How far a probability is from the nearest band cut or conformal edge. A vector this
        close to one could land on different sides in two languages' exp()."""
        edges = (*self._bands.values(), self._qhat, 1.0 - self._qhat)
        return min(abs(probability - edge) for edge in edges)

    def band(self, probability: float) -> str:
        if probability >= self._bands["critical"]:
            return "critical"
        if probability >= self._bands["high"]:
            return "high"
        return "medium" if probability >= self._bands["medium"] else "low"

    def conformal(self, probability: float) -> str:
        includes_fraud = (1.0 - probability) <= self._qhat
        includes_honest = probability <= self._qhat
        if includes_fraud == includes_honest:
            return "uncertain"
        return "flag" if includes_fraud else "clear"
