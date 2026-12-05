"""As-of building blocks over a frame already sorted by (reported_date, claim_id).

A claim's "earlier claims" are the rows above it, so every function here counts rows above the
current one and never looks below. Missing keys (null phone, no repairer) are code -1 and never
link to anything.
"""

from __future__ import annotations

import numpy as np
import polars as pl
from numpy.typing import NDArray

IntArray = NDArray[np.int64]
FloatArray = NDArray[np.float64]

# A shared entity with more claims than this is not a person-level link (a repairer, say), and
# enumerating its pairs would explode, so the caller must window it instead.
MAX_LINK_GROUP = 64


def factorize(column: pl.Series) -> IntArray:
    """Dense integer code per value, -1 for null."""
    dense = column.rank(method="dense")
    return (dense.fill_null(0).to_numpy().astype(np.int64)) - 1


def _group_starts(sorted_codes: IntArray) -> IntArray:
    """Index in the sorted array where each row's group begins."""
    n = len(sorted_codes)
    is_start = np.ones(n, dtype=bool)
    is_start[1:] = sorted_codes[1:] != sorted_codes[:-1]
    return np.maximum.accumulate(np.where(is_start, np.arange(n), 0))


def prior_counts(codes: IntArray) -> IntArray:
    """For each row, how many earlier rows share its code. Null codes (-1) count as zero."""
    n = len(codes)
    order = np.argsort(codes, kind="stable")
    position = np.arange(n) - _group_starts(codes[order])
    out = np.empty(n, dtype=np.int64)
    out[order] = position
    out[codes < 0] = 0
    return out


def window_totals(
    codes: IntArray, days: IntArray, window: int, values: FloatArray
) -> tuple[IntArray, FloatArray]:
    """Count and sum of `values` over earlier rows with the same code reported within `window`
    days before (or on) this row's report date. The current row is never included."""
    n = len(codes)
    order = np.argsort(codes, kind="stable")
    sorted_codes, sorted_days = codes[order], days[order]
    base = int(days.min()) if n else 0
    span = (int(days.max()) - base if n else 0) + window + 2
    key = sorted_codes * span + (sorted_days - base)
    floor_key = np.maximum(key - window, sorted_codes * span)
    first = np.searchsorted(key, floor_key, side="left")
    here = np.arange(n)
    cumulative = np.concatenate([[0.0], np.cumsum(values[order])])
    counts = np.empty(n, dtype=np.int64)
    sums = np.empty(n, dtype=np.float64)
    counts[order] = here - first
    sums[order] = cumulative[here] - cumulative[first]
    missing = codes < 0
    counts[missing], sums[missing] = 0, 0.0
    return counts, sums


def link_pairs(codes: IntArray, max_group: int = MAX_LINK_GROUP) -> tuple[IntArray, IntArray]:
    """Every (earlier, later) pair of rows that share a code. Row positions index the frame."""
    present = codes >= 0
    empty = np.empty(0, dtype=np.int64)
    if not present.any():
        return empty, empty
    largest = int(np.bincount(codes[present]).max())
    if largest > max_group:
        raise ValueError(f"a shared entity links {largest} claims, above the limit of {max_group}")
    order = np.argsort(codes, kind="stable")
    sorted_codes = codes[order]
    earlier: list[IntArray] = []
    later: list[IntArray] = []
    for step in range(1, largest):
        same = (sorted_codes[step:] == sorted_codes[:-step]) & (sorted_codes[step:] >= 0)
        earlier.append(order[:-step][same])
        later.append(order[step:][same])
    if not earlier:
        return empty, empty
    return np.concatenate(earlier), np.concatenate(later)


def count_per_row(rows: IntArray, size: int, weights: FloatArray | None = None) -> FloatArray:
    """Sum of weights (or a count) of the pairs that end at each row."""
    return np.bincount(rows, weights=weights, minlength=size).astype(np.float64)
