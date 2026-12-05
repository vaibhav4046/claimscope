"""As-of counting helpers and narrative near-duplicate detection."""

from __future__ import annotations

import numpy as np
import polars as pl
import pytest

from claimscope.models.asof import (
    count_per_row,
    factorize,
    link_pairs,
    prior_counts,
    window_totals,
)
from claimscope.models.shingle import minhash_signatures, similar_pairs, word_hash

STORY = (
    "I was driving along the high street at about thirty miles an hour when a white van "
    "pulled out of a side road and hit the front wing of my car before driving off"
)
OTHER = (
    "Overnight someone smashed the rear window of my parked hatchback and took a laptop bag "
    "and a coat from the back seat leaving glass all over the road outside my house"
)


def test_factorize_codes_equal_values_alike_and_nulls_as_minus_one() -> None:
    codes = factorize(pl.Series(["b", None, "a", "b", None, "c"]))
    assert codes.tolist() == [1, -1, 0, 1, -1, 2]


def test_prior_counts_count_only_earlier_rows() -> None:
    codes = np.array([0, 1, 0, 0, -1, 1], dtype=np.int64)
    assert prior_counts(codes).tolist() == [0, 0, 1, 2, 0, 1]


def test_window_totals_respect_the_window_and_exclude_the_row_itself() -> None:
    codes = np.array([0, 0, 0, 1, -1], dtype=np.int64)
    days = np.array([0, 5, 12, 3, 4], dtype=np.int64)
    values = np.array([1.0, 2.0, 4.0, 8.0, 16.0])
    counts, sums = window_totals(codes, days, 7, values)
    assert counts.tolist() == [0, 1, 1, 0, 0]
    assert sums.tolist() == [0.0, 1.0, 2.0, 0.0, 0.0]


def test_window_totals_never_look_ahead() -> None:
    codes = np.zeros(4, dtype=np.int64)
    days = np.array([0, 1, 2, 3], dtype=np.int64)
    counts, _ = window_totals(codes, days, 100, np.ones(4))
    assert counts.tolist() == [0, 1, 2, 3]


def test_link_pairs_lists_every_earlier_later_pair_once() -> None:
    codes = np.array([0, 1, 0, 0, -1, 1], dtype=np.int64)
    earlier, later = link_pairs(codes)
    assert sorted(zip(earlier.tolist(), later.tolist(), strict=True)) == [
        (0, 2),
        (0, 3),
        (1, 5),
        (2, 3),
    ]
    assert all(a < b for a, b in zip(earlier.tolist(), later.tolist(), strict=True))


def test_link_pairs_refuse_a_group_too_big_to_enumerate() -> None:
    with pytest.raises(ValueError, match="above the limit"):
        link_pairs(np.zeros(10, dtype=np.int64), max_group=5)
    assert link_pairs(np.array([-1, -1], dtype=np.int64))[0].size == 0


def test_count_per_row_sums_weights_at_the_later_row() -> None:
    rows = np.array([2, 2, 0], dtype=np.int64)
    assert count_per_row(rows, 4).tolist() == [1.0, 0.0, 2.0, 0.0]
    assert count_per_row(rows, 4, np.array([0.5, 0.25, 1.0])).tolist() == [1.0, 0.0, 0.75, 0.0]


def test_word_hash_is_stable() -> None:
    assert word_hash("van") == word_hash("van")
    assert word_hash("van") != word_hash("vans")


def test_signatures_are_deterministic_and_equal_for_equal_text() -> None:
    first = minhash_signatures([STORY, OTHER, STORY])
    again = minhash_signatures([STORY, OTHER, STORY])
    assert (first == again).all()
    assert (first[0] == first[2]).all()
    assert not (first[0] == first[1]).all()


def test_retold_stories_pair_up_within_the_day_window_only() -> None:
    retold = STORY.replace("thirty", "thirty five").replace("white", "silver")
    signatures = minhash_signatures([STORY, OTHER, retold, STORY])
    days = np.array([100, 100, 102, 120], dtype=np.int64)
    low, high, similarity = similar_pairs(signatures, days)
    pairs = {(int(a), int(b)): float(s) for a, b, s in zip(low, high, similarity, strict=True)}
    assert (0, 2) in pairs
    assert 0.5 <= pairs[(0, 2)] < 1.0
    assert (0, 1) not in pairs
    assert not any(3 in pair for pair in pairs)
    low, high, similarity = similar_pairs(signatures, days, day_window=30)
    assert (0, 3) in set(zip(low.tolist(), high.tolist(), strict=True))
    assert similarity.max() == pytest.approx(1.0)
