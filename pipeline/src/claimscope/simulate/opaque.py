"""Opaque entity numbers for the id columns.

The simulator creates entities in an order that follows its own labels (fraud groups are built
last), so an id's number is only safe to publish once it has been shuffled. A plain shuffle can
still correlate with fraud by chance when a few suppliers or rings carry most of the fraud, so
the shuffle is redrawn from the same seeded stream until the numbers carry no signal, on the
full table and on the train split alike.
"""

from __future__ import annotations

import math
from typing import Final

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate.plan import IntArray, stream

BoolArray = NDArray[np.bool_]
Counts = tuple[IntArray, IntArray]
BALANCE_HALF_WIDTH: Final = 0.01
MAX_DRAWS: Final = 400


def entity_auc(numbers: IntArray, counts: Counts) -> float:
    """AUC of the entity numbers as a fraud score, from the fraud and honest claim count of each
    entity. Claims of one entity tie and count half."""
    order = np.argsort(numbers)
    fraud, honest = counts[0][order], counts[1][order]
    pairs = float(fraud.sum()) * float(honest.sum())
    if pairs == 0.0:
        return 0.5
    below = np.cumsum(honest) - honest
    return float((fraud * (below + honest / 2.0)).sum() / pairs)


def view_counts(
    entity: IntArray, size: int, fraud: BoolArray, views: list[BoolArray]
) -> list[Counts]:
    """Fraud and honest claim counts per entity, within each view (a subset of the claims)."""
    counts: list[Counts] = []
    for view in views:
        used = view & (entity >= 0)
        counts.append(
            (
                np.bincount(entity[used & fraud], minlength=size).astype(np.int64),
                np.bincount(entity[used & ~fraud], minlength=size).astype(np.int64),
            )
        )
    return counts


def balanced_shuffle(rng: np.random.Generator, size: int, views: list[Counts]) -> IntArray:
    """The first shuffle of 1..size whose AUC is within BALANCE_HALF_WIDTH of 0.5 in every view,
    else the closest of MAX_DRAWS. The audit is the backstop if none is close enough."""
    best, best_gap = np.arange(size, dtype=np.int64), math.inf
    for _ in range(MAX_DRAWS):
        draw = rng.permutation(size).astype(np.int64)
        gap = max(abs(entity_auc(draw, counts) - 0.5) for counts in views)
        if gap < best_gap:
            best, best_gap = draw, gap
        if gap <= BALANCE_HALF_WIDTH:
            break
    return best + 1


def opaque_numbers(
    seed: int,
    entities: dict[str, IntArray],
    sizes: dict[str, int],
    fraud: BoolArray,
    train: BoolArray,
) -> dict[str, IntArray]:
    """A balanced seeded shuffle of 1..size for every id prefix. `entities` holds, per prefix,
    the entity index of every claim (negative where the claim has none)."""
    rng = stream(seed, "opaque-ids")
    views = [np.ones_like(fraud), train]
    return {
        prefix: balanced_shuffle(rng, size, view_counts(entities[prefix], size, fraud, views))
        for prefix, size in sizes.items()
    }
