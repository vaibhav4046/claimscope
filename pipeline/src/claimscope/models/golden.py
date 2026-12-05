"""Golden vectors: inputs with the reference scorer's answers, for the TypeScript parity test.

The set mixes real claims from every split, the highest and lowest scores, vectors sitting
exactly on a split threshold and one ulp above it (the two sides of x <= threshold), extreme
and constant vectors, and what-if overrides of single features. A vector whose probability lies
within BOUNDARY_MARGIN of a band cut or conformal edge is dropped, because the two languages'
exp() may differ in the last bit and tip it over; the number dropped is returned so the build
report can state it. Floats are written with Python's shortest round-trip repr, so reading the
file back gives the same doubles.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from claimscope.models.bundle import JsonDict
from claimscope.models.constants import SEED
from claimscope.models.reference import ReferenceModel
from claimscope.models.train import Splits

FloatArray = NDArray[np.float64]

MIN_VECTORS = 200
BOUNDARY_MARGIN = 1e-9
PER_SPLIT = 45
EXTREME_ROWS = 15
THRESHOLD_NODES = 30
OVERRIDE_BASES = 8
OVERRIDES_PER_BASE = 3


@dataclass(frozen=True)
class GoldenSet:
    payload: JsonDict
    dropped: int


def real_rows(
    matrix: FloatArray, splits: Splits, model: ReferenceModel, rng: np.random.Generator
) -> list[FloatArray]:
    """A random sample of every split, plus the highest and lowest scoring claims of the test
    split."""
    picked = [
        matrix[rng.choice(rows, size=min(PER_SPLIT, len(rows)), replace=False)]
        for rows in (splits.train, splits.valid, splits.test)
    ]
    raw = np.array([model.raw(row.tolist()) for row in matrix[splits.test]])
    order = np.argsort(raw)
    ends = np.concatenate([order[:EXTREME_ROWS], order[-EXTREME_ROWS:]])
    return [row for block in [*picked, matrix[splits.test][ends]] for row in block]


def threshold_rows(
    matrix: FloatArray, model: ReferenceModel, rng: np.random.Generator
) -> list[FloatArray]:
    """For sampled split nodes: a real claim with that feature set exactly to the threshold
    (the left branch) and to the next double above it (the right branch)."""
    rows: list[FloatArray] = []
    for _ in range(THRESHOLD_NODES):
        tree = model.trees[int(rng.integers(len(model.trees)))]
        node = int(rng.integers(len(tree.split_feature)))
        feature, threshold = tree.split_feature[node], tree.threshold[node]
        base = matrix[int(rng.integers(len(matrix)))].copy()
        for value in (threshold, math.nextafter(threshold, math.inf)):
            row = base.copy()
            row[feature] = value
            rows.append(row)
    return rows


def extreme_rows(matrix: FloatArray) -> list[FloatArray]:
    """Constant and out-of-range vectors: all zero, the column minima and maxima, the maxima
    scaled up a thousandfold, and a negative and a tiny positive constant."""
    low, high = matrix.min(axis=0), matrix.max(axis=0)
    width = matrix.shape[1]
    return [
        np.zeros(width),
        low,
        high,
        high * 1000.0,
        np.full(width, -1e6),
        np.full(width, 1e-300),
    ]


def override_rows(matrix: FloatArray, rng: np.random.Generator) -> list[FloatArray]:
    """What-if edits: a real claim with one feature replaced by another claim's value."""
    rows: list[FloatArray] = []
    for _ in range(OVERRIDE_BASES):
        base = matrix[int(rng.integers(len(matrix)))]
        for feature in rng.choice(matrix.shape[1], size=OVERRIDES_PER_BASE, replace=False):
            row = base.copy()
            row[feature] = matrix[int(rng.integers(len(matrix))), feature]
            rows.append(row)
    return rows


def vector_json(model: ReferenceModel, row: Sequence[float]) -> JsonDict:
    scored = model.score_vector(row)
    return {
        "features": {name: float(v) for name, v in zip(model.names, row, strict=True)},
        **scored.as_json(),
    }


def build_golden(model: ReferenceModel, matrix: FloatArray, splits: Splits) -> GoldenSet:
    """At least MIN_VECTORS distinct vectors, or a ValueError."""
    rng = np.random.default_rng(SEED)
    candidates = [
        *real_rows(matrix, splits, model, rng),
        *threshold_rows(matrix, model, rng),
        *extreme_rows(matrix),
        *override_rows(matrix, rng),
    ]
    seen: set[tuple[float, ...]] = set()
    vectors: list[JsonDict] = []
    dropped = 0
    for row in candidates:
        key = tuple(row.tolist())
        if key in seen:
            continue
        seen.add(key)
        entry = vector_json(model, row.tolist())
        if model.boundary_distance(entry["probability"]) < BOUNDARY_MARGIN:
            dropped += 1
            continue
        vectors.append(entry)
    if len(vectors) < MIN_VECTORS:
        raise ValueError(f"only {len(vectors)} golden vectors, need {MIN_VECTORS}")
    return GoldenSet({"version": model.version, "vectors": vectors}, dropped)
