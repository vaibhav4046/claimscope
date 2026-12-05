"""Benchmark metric definitions: covered positives, hit tier, name-only and report lines."""

from __future__ import annotations

import json

import pytest
from aml_fixtures import ENTRIES, make_entry

from claimscope.aml.baseline import BaselineResult
from claimscope.aml.bench_report import NOTES, Outcomes, build_metrics, build_report
from claimscope.aml.cases import QueryCase, is_normalisation_covered
from claimscope.aml.config import MatcherConfig
from claimscope.aml.evaluate import (
    Item,
    LabelCount,
    Tally,
    evaluate_matcher,
    name_only_request,
    uncovered_recall,
)
from claimscope.aml.index_io import SanctionsData
from claimscope.aml.latency import Latency
from claimscope.aml.match import Matcher, ScreenRequest
from claimscope.aml.tuning import Operating
from claimscope.aml.types import Entry

PRIMARY = "Alexander Dmitrievich Vorontsov"


def entry_with_alias() -> Entry:
    return make_entry("T:1", PRIMARY, ("Sasha Vorontsov",), (1970,), ("RU",))


@pytest.mark.parametrize(
    ("query", "covered"),
    [
        ("ALEXANDER DMITRIEVICH VORONTSOV", True),
        ("Vorontsov, Alexander  Dmitrievich", True),
        ("Dmitrievich Alexander Vorontsov", True),
        ("alexander dmitrievich vorontsov", True),
        ("Alexandre Dmitrievich Vorontsov", False),
        ("A. Dmitrievich Vorontsov", False),
        ("Alexander Vorontsov", False),
        ("Sasha Vorontsov", True),
    ],
)
def test_normalisation_covered_means_equal_to_a_listed_name_ignoring_order(
    query: str, covered: bool
) -> None:
    assert is_normalisation_covered(query, entry_with_alias()) is covered


def test_a_latin_respelling_is_covered_only_when_the_list_holds_that_spelling() -> None:
    primary_only = make_entry("T:3", "Mohammed Hassan")
    with_spelling = make_entry("T:4", "Mohammed Hassan", ("Muhammad Hassan",))
    assert not is_normalisation_covered("Muhammad Hassan", primary_only)
    assert is_normalisation_covered("Muhammad Hassan", with_spelling)


def test_tally_reports_recall_with_and_without_covered_positives_and_hit_recall() -> None:
    tally = Tally()
    tally.add_positive("typo", True, hit=True)
    tally.add_positive("typo", False)
    tally.add_positive("alias", True, covered=True)
    tally.add_positive("case_punctuation", True, covered=True, hit=True)

    assert tally.recall() == 0.75
    assert tally.hit_recall() == 0.5
    assert uncovered_recall(tally.by_label.values()) == (2, 0.5)
    assert uncovered_recall([tally.by_label["alias"]]) == (0, None)
    assert uncovered_recall([tally.by_label["typo"]]) == (2, 0.5)
    assert tally.per_label_recall()[-1] == ("typo", 2, 0.5)


def test_uncovered_recall_is_none_when_every_positive_is_covered() -> None:
    assert uncovered_recall([LabelCount(n=3, detected=3, covered=3, covered_detected=3)]) == (
        0,
        None,
    )


def test_name_only_request_keeps_the_name_and_drops_every_identifier() -> None:
    stripped = name_only_request(ScreenRequest("Ann Lee", 1970, "GB", "person"))
    assert stripped == ScreenRequest("Ann Lee")


def _items(matcher: Matcher, cases: list[QueryCase]) -> list[Item]:
    return [(case, matcher.components(case.request)) for case in cases]


def test_evaluate_matcher_records_hit_tier_and_covered_flags() -> None:
    matcher = Matcher(ENTRIES, MatcherConfig())
    exact = QueryCase(
        "positive", "case_punctuation", ScreenRequest("BORIS IVANOVICH KARELIN"), 0, "t", True
    )
    typo = QueryCase("positive", "typo", ScreenRequest("Borris Ivanovich Karelin"), 0, "t")
    tally = evaluate_matcher(matcher, _items(matcher, [exact, typo]))
    # The exact name is a hit; the one-letter typo only reaches review, so it is not a hit.
    assert (tally.positives, tally.detected, tally.hit_detected) == (2, 2, 1)
    assert uncovered_recall(tally.by_label.values()) == (1, 1.0)
    assert tally.by_label["case_punctuation"].covered == 1
    assert tally.by_label["typo"].covered == 0


def test_name_only_evaluation_drops_the_entity_type_filter_and_birth_year() -> None:
    matcher = Matcher(ENTRIES, MatcherConfig())
    wrong_type = QueryCase(
        "positive",
        "token_swap",
        ScreenRequest("Anatoly Verhoeven", None, None, "organisation"),
        1,
        "t",
    )
    wrong_year = QueryCase(
        "hard_negative", "dob", ScreenRequest("Mohammed Hassan", 1999), None, "t"
    )
    items = _items(matcher, [wrong_type, wrong_year])

    with_identifiers = evaluate_matcher(matcher, items)
    name_only = evaluate_matcher(matcher, items, name_only=True)

    assert with_identifiers.detected == 0  # an organisation query never sees a person entry
    assert (with_identifiers.hard_hit, with_identifiers.hard_flagged) == (0, 0)  # 1999 disagrees
    assert name_only.detected == 1
    assert (name_only.hard_hit, name_only.hard_flagged) == (1, 1)


def _synthetic_outcomes() -> Outcomes:
    test = Tally()
    test.add_positive("typo", True, hit=True)
    test.add_positive("typo", False)
    test.add_positive("case_punctuation", True, covered=True, hit=True)
    test.add_positive("alias", True, covered=True)
    for flagged in (True, False, False):
        test.add_random(flagged)
    for hit, flagged in ((True, True), (False, True), (False, True), (False, True), (False, False)):
        test.add_hard(hit, flagged)

    name_only = Tally()
    for found in (True, True, False, False):
        name_only.add_positive("typo", found)
    for flagged in (True, True, False):
        name_only.add_random(flagged)
    for _ in range(5):
        name_only.add_hard(True, True)

    baseline = Tally()
    for found in (True, True, True, False):
        baseline.add_positive("typo", found)
    for flagged in (True, False, False):
        baseline.add_random(flagged)
    for _ in range(5):
        baseline.add_hard(True, True)
    tuning = {"ratio": (80.0, 0.5), "token_sort_ratio": (75.0, 0.6)}
    return Outcomes(
        test, test, name_only, BaselineResult("token_sort_ratio", 75.0, baseline, tuning)
    )


LATENCY = Latency(p50=1.23456, p95=4.56789, load_ms=10.0, cold_start_ms=20.0, queries=200)


def test_metrics_label_each_line_from_the_tally_that_defines_it() -> None:
    data = SanctionsData("v", "2026-01-01", "2026-01-01", ENTRIES, MatcherConfig())
    benchmark = build_metrics(data, MatcherConfig(), _synthetic_outcomes(), LATENCY)["benchmark"]

    assert (benchmark["precision"], benchmark["recall"], benchmark["f1"]) == (0.6, 0.75, 0.6667)
    assert benchmark["strict"] == {"precision": 0.375, "recall": 0.75, "f1": 0.5}
    assert benchmark["nameOnly"] == {"precision": 0.2222, "recall": 0.5, "f1": 0.3077}
    assert benchmark["baselineRapidfuzz"] == {"precision": 0.3333, "recall": 0.75, "f1": 0.4615}
    assert benchmark["hardNegatives"] == {
        "n": 5,
        "falsePositiveRate": 0.2,
        "alertRateAtReview": 0.8,
    }
    assert (benchmark["positives"], benchmark["negatives"]) == (4, 8)
    assert [row["type"] for row in benchmark["byPerturbation"]] == [
        "typo",
        "alias",
        "case_punctuation",
    ]


def test_report_adds_hit_recall_covered_recall_and_baseline_tuning() -> None:
    chosen = Operating(MatcherConfig(), 0.9, 0.6, 1.15)
    report = build_report(
        chosen,
        [chosen],
        seed=7,
        weight_search_f1=0.95,
        outcomes=_synthetic_outcomes(),
        latency=LATENCY,
    )

    assert report["testHalf"]["hitRecall"] == 0.5
    assert report["testHalf"]["recallExcludingCovered"] == 0.5
    assert report["testHalf"]["positivesExcludingCovered"] == 2
    covered = report["normalisationCovered"]
    assert (covered["covered"], covered["recallExcludingCovered"]) == (2, 0.5)
    rows = {row["type"]: row for row in covered["byPerturbation"]}
    assert rows["typo"]["recallExcludingCovered"] == 0.5
    assert rows["alias"]["recallExcludingCovered"] is None
    assert report["baseline"]["scorer"] == "token_sort_ratio"
    assert report["baselineTuning"] == [
        {"scorer": "ratio", "threshold": 80.0, "tuneF1": 0.5},
        {"scorer": "token_sort_ratio", "threshold": 75.0, "tuneF1": 0.6},
    ]
    assert json.loads(json.dumps(report)) == report


def test_report_notes_use_no_long_dashes() -> None:
    long_dashes = (chr(0x2014), chr(0x2013))
    assert NOTES
    assert not [note for note in NOTES if any(dash in note for dash in long_dashes)]
