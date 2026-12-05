"""Benchmark machinery: perturbations, scoring definitions, threshold choice and case building."""

from __future__ import annotations

import random
from collections import Counter

import numpy as np
import pytest

from claimscope.aml.bench_names import random_person_name
from claimscope.aml.cases import (
    HARD_NEGATIVES,
    POSITIVES_PER_TYPE,
    RANDOM_NEGATIVES,
    QueryCase,
    build_cases,
    is_normalisation_covered,
)
from claimscope.aml.evaluate import (
    Tally,
    evaluate_scores,
)
from claimscope.aml.index_io import read_index
from claimscope.aml.match import ScreenRequest
from claimscope.aml.normalise import normalise_name
from claimscope.aml.perturb import PERTURBATIONS, perturb
from claimscope.aml.pool import common_name_groups
from claimscope.aml.tuning import THRESHOLDS, choose_thresholds
from claimscope.aml.types import Entry, NameVariant

PRIMARY = "Alexander Dmitrievich Vorontsov"


def entry_with_alias() -> Entry:
    names = (
        NameVariant(PRIMARY, normalise_name(PRIMARY), "primary"),
        NameVariant("Sasha Vorontsov", "sasha vorontsov", "alias"),
    )
    return Entry(
        "T:1", "UK", "person", PRIMARY, names, (1970,), ("RU",), (), None, "https://x.test"
    )


def sorted_tokens(text: str) -> list[str]:
    return sorted(normalise_name(text).split())


@pytest.mark.parametrize("label", PERTURBATIONS)
def test_perturbation_is_deterministic_for_a_seed(label: str) -> None:
    entry = entry_with_alias()
    first = [perturb(entry, label, random.Random(seed)) for seed in range(20)]
    second = [perturb(entry, label, random.Random(seed)) for seed in range(20)]
    assert first == second
    assert any(query is not None for query in first)


@pytest.mark.parametrize("label", [p for p in PERTURBATIONS if p != "case_punctuation"])
def test_perturbation_changes_the_name_it_is_named_for(label: str) -> None:
    entry = entry_with_alias()
    queries = [perturb(entry, label, random.Random(seed)) for seed in range(30)]
    changed = [q for q in queries if q is not None and normalise_name(q) != normalise_name(PRIMARY)]
    assert changed, label


def test_case_and_punctuation_perturbation_is_erased_by_normalisation() -> None:
    entry = entry_with_alias()
    for seed in range(60):
        query = perturb(entry, "case_punctuation", random.Random(seed))
        assert query is not None
        assert sorted_tokens(query) == sorted_tokens(PRIMARY), query


def test_dropped_token_perturbations_need_enough_tokens() -> None:
    two_tokens = Entry(
        "T:2",
        "UK",
        "person",
        "Ann Lee",
        (NameVariant("Ann Lee", "ann lee", "primary"),),
        (),
        (),
        (),
        None,
        "https://x.test",
    )
    assert perturb(two_tokens, "dropped_middle", random.Random(1)) is None
    assert perturb(two_tokens, "dropped_token", random.Random(1)) is None
    assert perturb(two_tokens, "alias", random.Random(1)) is None


def test_random_names_are_reproducible_and_have_at_least_two_words() -> None:
    first = [random_person_name(random.Random(seed)) for seed in range(50)]
    assert first == [random_person_name(random.Random(seed)) for seed in range(50)]
    assert all(len(name.split()) >= 2 for name in first)


def test_tally_precision_recall_and_f1_follow_the_stated_definitions() -> None:
    tally = Tally()
    for detected in (True, True, True, False):
        tally.add_positive("typo", detected)
    tally.add_random(flagged=True)
    tally.add_random(flagged=False)
    tally.add_hard(hit=False, flagged=True)
    tally.add_hard(hit=True, flagged=True)

    assert tally.recall() == 0.75
    assert tally.precision() == pytest.approx(3 / 5)  # 3 detected, 1 random + 1 hard hit
    assert tally.precision(strict=True) == pytest.approx(3 / 6)  # strict also counts the flag
    assert tally.f1() == pytest.approx(2 * 0.6 * 0.75 / (0.6 + 0.75))
    assert tally.per_label_recall() == [("typo", 4, 0.75)]


def test_tally_of_nothing_is_zero_not_a_division_error() -> None:
    tally = Tally()
    assert (tally.precision(), tally.recall(), tally.f1()) == (0.0, 0.0, 0.0)


def test_evaluate_scores_uses_one_tier_for_hard_negatives() -> None:
    request = ScreenRequest("x y")
    cases = [
        QueryCase("positive", "typo", request, 0, "test"),
        QueryCase("random_negative", "random", request, None, "test"),
        QueryCase("hard_negative", "dob", request, None, "test"),
    ]
    top = np.array([0.9, 0.5, 0.9])
    source = np.array([0.9, -1.0, -1.0])
    tally = evaluate_scores(cases, top, source, 0.8)
    assert (tally.detected, tally.random_false, tally.hard_hit, tally.hard_flagged) == (1, 0, 1, 1)


def test_choose_thresholds_keeps_hard_negatives_below_hit_and_reports_f1() -> None:
    positive = np.full(10, 0.99)
    random_top = np.full(10, 0.10)
    hard_top = np.full(10, 0.90)

    review, hit, f1, hit_recall = choose_thresholds(positive, random_top, hard_top)

    assert 0.90 < hit <= 0.99
    assert review <= hit
    assert hit_recall == 1.0
    assert f1 == 1.0
    assert hit in THRESHOLDS


def test_choose_thresholds_lowers_recall_when_hard_negatives_overlap_positives() -> None:
    positive = np.concatenate([np.full(5, 0.99), np.full(5, 0.85)])
    hard_top = np.full(10, 0.90)
    _review, hit, _f1, hit_recall = choose_thresholds(positive, np.full(10, 0.1), hard_top)
    assert hit > 0.90
    assert hit_recall == 0.5


@pytest.fixture(scope="module")
def shipped_cases() -> tuple[list[Entry], list[QueryCase]]:
    entries = read_index().entries
    return entries, build_cases(entries, 7)


def test_cases_are_deterministic_and_balanced_across_halves(
    shipped_cases: tuple[list[Entry], list[QueryCase]],
) -> None:
    entries, cases = shipped_cases
    assert cases == build_cases(entries, 7)
    assert cases != build_cases(entries, 8)
    counts = Counter((c.kind, c.half) for c in cases)
    for half in ("tune", "test"):
        assert counts["positive", half] == POSITIVES_PER_TYPE * len(PERTURBATIONS)
        assert counts["random_negative", half] == RANDOM_NEGATIVES
        assert counts["hard_negative", half] == HARD_NEGATIVES


def test_random_negatives_never_equal_a_listed_name(
    shipped_cases: tuple[list[Entry], list[QueryCase]],
) -> None:
    entries, cases = shipped_cases
    listed = {n.normalised for e in entries for n in e.names}
    clashes = [
        c.request.name
        for c in cases
        if c.kind == "random_negative" and normalise_name(c.request.name) in listed
    ]
    assert clashes == []


def test_hard_negatives_disagree_with_every_holder_of_the_name(
    shipped_cases: tuple[list[Entry], list[QueryCase]],
) -> None:
    entries, cases = shipped_cases
    holders = common_name_groups(entries)
    checked = 0
    for case in (c for c in cases if c.kind == "hard_negative"):
        key = " ".join(sorted(normalise_name(case.request.name).split()))
        assert key in holders, case.request.name
        years = {y for h in holders[key] for y in h.dob_years}
        if case.request.dob_year is not None:
            assert case.request.dob_year not in years
            checked += 1
    assert checked > 0


def test_covered_flag_marks_designed_normalisation_cases_and_not_typos(
    shipped_cases: tuple[list[Entry], list[QueryCase]],
) -> None:
    entries, cases = shipped_cases
    positives = [c for c in cases if c.kind == "positive"]
    for label in ("case_punctuation", "alias", "token_swap"):
        assert all(c.covered for c in positives if c.label == label), label
    assert not all(c.covered for c in positives if c.label == "typo")
    assert not any(c.covered for c in cases if c.kind != "positive")
    for case in positives:
        entry = entries[case.source_entry or 0]
        assert case.covered == is_normalisation_covered(case.request.name, entry)
