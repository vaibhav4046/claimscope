"""Cluster bootstrap for two models scored on the same claims.

Claims from one ring, or from one claimant, are not independent, so whole clusters are resampled
rather than single claims. Both models are scored on the same resample, which makes the interval
of their difference a paired one.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping

import numpy as np
from numpy.typing import NDArray

from claimscope.models import evaluation as ev

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
IntArray = NDArray[np.int64]

METRICS = ("prAuc", "rocAuc", "precisionTop2", "recallTop2")
TOP_PERCENT = 2
LEVEL = 0.95


def score_metrics(scores: FloatArray, is_fraud: BoolArray) -> dict[str, float]:
    top = ev.top_points(scores, is_fraud, (TOP_PERCENT,))[0]
    return {
        "prAuc": ev.pr_auc(scores, is_fraud),
        "rocAuc": ev.roc_auc(scores, is_fraud),
        "precisionTop2": top.precision,
        "recallTop2": top.recall,
    }


def cluster_rows(clusters: NDArray[np.str_]) -> tuple[IntArray, IntArray, IntArray]:
    """Rows grouped by cluster: (row order, start of each cluster, size of each cluster)."""
    _, inverse, sizes = np.unique(clusters, return_inverse=True, return_counts=True)
    order = np.argsort(inverse, kind="stable")
    starts = np.r_[0, np.cumsum(sizes)[:-1]]
    return order, starts.astype(np.int64), sizes.astype(np.int64)


def resample(
    order: IntArray, starts: IntArray, sizes: IntArray, rng: np.random.Generator
) -> IntArray:
    """Row indices of one bootstrap sample: as many clusters as there are, with replacement."""
    picked = rng.integers(0, len(sizes), size=len(sizes))
    lengths = sizes[picked]
    offsets = np.arange(lengths.sum()) - np.repeat(np.cumsum(lengths) - lengths, lengths)
    return np.asarray(order[np.repeat(starts[picked], lengths) + offsets], dtype=np.int64)


def interval(values: list[float]) -> tuple[float, float]:
    low, high = np.quantile(values, [(1 - LEVEL) / 2, 1 - (1 - LEVEL) / 2])
    return float(low), float(high)


def bootstrap(
    scores: Mapping[str, FloatArray],
    is_fraud: BoolArray,
    clusters: NDArray[np.str_],
    *,
    pair: tuple[str, str],
    draws: int,
    seed: int,
    metrics: Callable[[FloatArray, BoolArray], dict[str, float]] = score_metrics,
) -> dict[str, object]:
    """Point estimate and interval of every metric for every model, and of `pair[0] - pair[1]`."""
    if draws < 1:
        raise ValueError("draws must be at least 1")
    if any(len(s) != len(is_fraud) for s in scores.values()) or len(clusters) != len(is_fraud):
        raise ValueError("scores, labels and clusters must have the same length")
    if is_fraud.all() or not is_fraud.any():
        raise ValueError("both fraud and honest claims are needed")
    grouped = cluster_rows(clusters)
    rng = np.random.default_rng(seed)
    samples: dict[str, list[dict[str, float]]] = {name: [] for name in scores}
    skipped = 0
    for _ in range(draws):
        rows = resample(*grouped, rng)
        labels = is_fraud[rows]
        if labels.all() or not labels.any():
            skipped += 1
            continue
        for name, values in scores.items():
            samples[name].append(metrics(values[rows], labels))
    if skipped == draws:
        raise ValueError("no bootstrap sample held both classes")
    point = {name: metrics(values, is_fraud) for name, values in scores.items()}

    def block(value: float, draws_of: list[float]) -> dict[str, float]:
        low, high = interval(draws_of)
        return {"value": ev.rounded(value), "low": ev.rounded(low), "high": ev.rounded(high)}

    first, second = pair
    return {
        "level": LEVEL,
        "draws": draws - skipped,
        "clusters": len(grouped[2]),
        "models": {
            name: {m: block(point[name][m], [s[m] for s in samples[name]]) for m in point[name]}
            for name in scores
        },
        "difference": {
            m: block(
                point[first][m] - point[second][m],
                [a[m] - b[m] for a, b in zip(samples[first], samples[second], strict=True)],
            )
            for m in point[first]
        },
    }
