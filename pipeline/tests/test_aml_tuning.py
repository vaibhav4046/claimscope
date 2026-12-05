"""Tuning, baseline and the live panel data, on a handful of invented entries."""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import pytest
from aml_fixtures import ENTRIES, make_entry

from claimscope.aml.baseline import SCORERS, best_threshold, entry_scores, run_baseline
from claimscope.aml.cases import QueryCase
from claimscope.aml.config import MatcherConfig
from claimscope.aml.live import STATS19_BRIEF_LATEST_YEAR, build_live, latest_collision_year
from claimscope.aml.match import Matcher, ScreenRequest
from claimscope.aml.tuning import (
    CaseArrays,
    _top_and_source,
    build_arrays,
    tune_adjustments,
    tune_weights,
)
from claimscope.aml.types import Entry, ListId


def _with(entry: Entry, on: str | None, program: str, list_id: ListId = "UK") -> Entry:
    return replace(entry, designated_on=on, programs=(program,), list=list_id)


def case(kind: str, label: str, request: ScreenRequest, source: int | None = None) -> QueryCase:
    return QueryCase(kind, label, request, source, "tune")


CASES = [
    case("positive", "typo", ScreenRequest("Boris Ivanovich Karelyn", 1961, "RU"), 0),
    case("positive", "token_swap", ScreenRequest("Verhoeven Anatoly"), 1),
    case("positive", "initials", ScreenRequest("B. Ivanovich Karelin"), 0),
    case(
        "positive",
        "typo",
        ScreenRequest("Northstar Shiping Company", None, None, "organisation"),
        2,
    ),
    case("random_negative", "random", ScreenRequest("Qxzvwk Jfhpqz")),
    case("random_negative", "random", ScreenRequest("Oliver Smith", 1990, "GB")),
    case("hard_negative", "dob", ScreenRequest("Mohammed Hassan", 1999)),
    case("hard_negative", "both", ScreenRequest("Hassan Mohammed", 1999, "GB")),
]


@pytest.fixture(scope="module")
def arrays() -> tuple[Matcher, CaseArrays]:
    matcher = Matcher(ENTRIES, MatcherConfig())
    scored = [matcher.components(c.request) for c in CASES]
    return matcher, build_arrays(matcher, CASES, scored)


def test_vectorised_scores_equal_the_real_matcher(arrays: tuple[Matcher, CaseArrays]) -> None:
    matcher, case_arrays = arrays
    top, source = _top_and_source(case_arrays, matcher.config)
    for index, item in enumerate(CASES):
        result = matcher.screen(item.request)
        # The matcher only returns matches at or above review; the true top may be lower.
        expected = result.top_score
        assert top[index] == pytest.approx(expected, abs=1e-12), item.request.name
        if item.source_entry is not None:
            hit = [m for m in result.matches if m.entry_id == ENTRIES[item.source_entry].id]
            if hit:
                assert source[index] == pytest.approx(hit[0].score, abs=1e-12)


def test_case_arrays_record_the_case_kinds_and_valid_candidates(
    arrays: tuple[Matcher, CaseArrays],
) -> None:
    _matcher, case_arrays = arrays
    assert case_arrays.positive.sum() == 4
    assert case_arrays.random_negative.sum() == 2
    assert case_arrays.hard_negative.sum() == 2
    assert case_arrays.valid[0].any()
    assert case_arrays.source[0].any()
    assert not case_arrays.valid[4].any()


def test_tuned_weights_sum_to_one_and_stay_in_range(arrays: tuple[Matcher, CaseArrays]) -> None:
    _matcher, case_arrays = arrays
    tuned, f1 = tune_weights(case_arrays, MatcherConfig())
    total = tuned.weight_jaro_winkler + tuned.weight_coverage + tuned.weight_trigram
    assert total == pytest.approx(1.0)
    assert 0.0 < f1 <= 1.0
    assert tuned.dob_disagree == MatcherConfig().dob_disagree


def test_adjustment_search_returns_operating_points_best_first(
    arrays: tuple[Matcher, CaseArrays],
) -> None:
    _matcher, case_arrays = arrays
    points = tune_adjustments(case_arrays, MatcherConfig())
    objectives = [p.objective for p in points]
    assert objectives == sorted(objectives, reverse=True)
    assert len(points) == 3**5
    best = points[0]
    assert best.config.review <= best.config.hit
    assert best.objective == pytest.approx(best.f1 + 0.25 * best.hit_recall)


def test_baseline_scores_exact_names_at_100_and_picks_a_threshold() -> None:
    top, source = entry_scores(ENTRIES, CASES, "token_sort_ratio")
    assert source[1] == pytest.approx(100.0)  # token order does not matter
    assert top[4] < 60
    result = run_baseline(ENTRIES, CASES, CASES)
    assert result.scorer in SCORERS
    assert 50 <= result.threshold <= 100
    assert result.tally.positives == 4
    assert best_threshold(CASES, top, source)[1] >= result.tally.f1()


def test_baseline_tries_four_scorers_and_keeps_the_best_by_tuning_f1() -> None:
    assert set(SCORERS) == {"ratio", "token_sort_ratio", "token_set_ratio", "WRatio"}
    result = run_baseline(ENTRIES, CASES, CASES)
    assert set(result.tuning) == set(SCORERS)
    best_f1 = max(f1 for _threshold, f1 in result.tuning.values())
    assert result.tuning[result.scorer][1] == best_f1
    assert result.threshold == result.tuning[result.scorer][0]


def test_baseline_selection_uses_the_tuning_half_and_scores_the_test_half_once() -> None:
    tune = [c for c in CASES if c.kind != "hard_negative"]
    test = [c for c in CASES if c.kind == "hard_negative"]
    result = run_baseline(ENTRIES, tune, test)
    assert (result.tally.positives, result.tally.hard_negatives) == (0, 2)
    assert result.tuning[result.scorer] == best_threshold(
        tune, *entry_scores(ENTRIES, tune, result.scorer)
    )


@pytest.mark.parametrize(
    ("scorer", "swapped_score"),
    [("ratio", 65.2), ("token_sort_ratio", 100.0), ("token_set_ratio", 100.0), ("WRatio", 95.0)],
)
def test_each_baseline_scorer_is_wired_to_the_function_it_is_named_for(
    scorer: str, swapped_score: float
) -> None:
    exact = case("positive", "typo", ScreenRequest("Boris Ivanovich Karelin"), 0)
    swapped = case("positive", "token_swap", ScreenRequest("Karelin Ivanovich Boris"), 0)
    _top, source = entry_scores(ENTRIES, [exact, swapped], scorer)
    assert source[0] == pytest.approx(100.0)
    assert source[1] == pytest.approx(swapped_score, abs=0.5)  # scores are whole numbers


def test_live_panel_counts_recent_designations_from_the_lists_own_date() -> None:
    uk = [
        _with(make_entry("U:1", "Alpha One"), "2026-11-30", "Russia"),
        _with(make_entry("U:2", "Beta Two"), "2026-09-03", "Iran"),
        _with(make_entry("U:3", "Gamma Three"), "2026-09-02", "Iran"),
        _with(make_entry("U:4", "Delta Four"), None, "Syria"),
    ]
    ofac = _with(make_entry("O:1", "Epsilon Five"), None, "SDGT", list_id="OFAC")

    live = build_live([*uk, ofac], "2026-12-02", "2026-12-01", 2023)["sanctions"]

    assert (live["ukEntries"], live["ofacEntries"]) == (4, 1)
    assert live["ukDesignatedLast90Days"] == 2  # 2026-09-03 is exactly 90 days back, inclusive
    assert [r["id"] for r in live["recentUk"]] == ["U:1", "U:2", "U:3"]
    assert live["byRegimeLast90Days"] == [
        {"regime": "Iran", "count": 1},
        {"regime": "Russia", "count": 1},
    ]


def test_latest_collision_year_prefers_the_stats19_summary(tmp_path: Path) -> None:
    summary = tmp_path / "stats19_summary.json"
    assert latest_collision_year(summary) == STATS19_BRIEF_LATEST_YEAR
    summary.write_text(json.dumps({"years": []}), encoding="utf-8")
    assert latest_collision_year(summary) == STATS19_BRIEF_LATEST_YEAR
    summary.write_text(json.dumps({"years": [2019, 2023, 2021]}), encoding="utf-8")
    assert latest_collision_year(summary) == 2023
