"""Similarity primitives, the staged matcher, the pool and the index file round trip."""

from __future__ import annotations

import random
from pathlib import Path

import pytest
from aml_fixtures import ENTRIES, make_entry
from rapidfuzz.distance import JaroWinkler

from claimscope.aml.config import MatcherConfig, config_from_json, config_to_json
from claimscope.aml.index_io import SanctionsData, read_index, write_index
from claimscope.aml.match import MAX_MATCHES, Matcher, ScreenRequest
from claimscope.aml.normalise import normalise_name, tokens_of
from claimscope.aml.pool import build_pool, common_name_groups
from claimscope.aml.similarity import (
    jaro_winkler,
    prepare,
    score_pair,
    token_coverage,
    token_jaro_winkler,
    trigram_cosine,
)


@pytest.fixture(scope="module")
def matcher() -> Matcher:
    return Matcher(ENTRIES, MatcherConfig())


def test_jaro_winkler_matches_textbook_values() -> None:
    assert jaro_winkler("martha", "marhta") == pytest.approx(0.9611111111111111, abs=1e-12)
    assert jaro_winkler("dixon", "dicksonx") == pytest.approx(0.8133333333333332, abs=1e-12)
    assert jaro_winkler("", "") == 1.0
    assert jaro_winkler("a", "") == 0.0
    assert jaro_winkler("abc", "xyz") == 0.0


def test_jaro_winkler_agrees_with_rapidfuzz_on_random_strings() -> None:
    rng = random.Random(7)
    for _ in range(2000):
        a = "".join(rng.choice("abcdefgh") for _ in range(rng.randint(1, 12)))
        b = "".join(rng.choice("abcdefgh") for _ in range(rng.randint(1, 12)))
        assert jaro_winkler(a, b) == pytest.approx(JaroWinkler.similarity(a, b), abs=1e-12)


def test_token_alignment_ignores_order_and_penalises_dropped_tokens() -> None:
    full = tokens_of("boris ivanovich karelin")
    assert token_jaro_winkler(tokens_of("karelin boris ivanovich"), full) == 1.0
    assert token_jaro_winkler(tokens_of("boris karelin"), full) == pytest.approx(2 / 3)
    assert token_jaro_winkler((), full) == 0.0


def test_token_alignment_lets_an_initial_stand_for_a_name() -> None:
    assert token_jaro_winkler(tokens_of("b karelin"), tokens_of("boris karelin")) > 0.9


def test_coverage_is_dice_overlap_of_token_sets() -> None:
    assert token_coverage(("a", "b"), ("b", "c")) == 0.5
    assert token_coverage(("a",), ()) == 0.0


def test_trigram_cosine_is_one_for_identical_and_zero_for_disjoint() -> None:
    assert trigram_cosine(prepare("karelin"), prepare("karelin")) == pytest.approx(1.0, abs=1e-12)
    assert trigram_cosine(prepare("aaaa"), prepare("zzzz")) == 0.0
    assert 0.0 < trigram_cosine(prepare("karelin"), prepare("karelyn")) < 1.0


def test_score_pair_of_a_name_with_itself_is_perfect() -> None:
    pair = score_pair(prepare("boris karelin"), prepare("boris karelin"))
    assert pair.jaro_winkler == 1.0
    assert pair.coverage == 1.0
    assert pair.trigram == pytest.approx(1.0, abs=1e-12)


def test_exact_name_is_a_hit_on_the_right_entry(matcher: Matcher) -> None:
    result = matcher.screen(ScreenRequest("Boris Ivanovich Karelin"))
    assert result.decision == "hit"
    assert result.matches[0].entry_id == "T:1"
    assert result.top_score == result.matches[0].score


def test_reordered_and_misspelled_names_are_still_found(matcher: Matcher) -> None:
    for query in ("KARELIN, Boris Ivanovich", "Boris Ivanovich Karelyn", "Anatoli Verhoeven"):
        result = matcher.screen(ScreenRequest(query))
        assert result.decision != "clear", query


def test_unrelated_name_is_clear_with_no_matches(matcher: Matcher) -> None:
    result = matcher.screen(ScreenRequest("Qxzvwk Jfhpqz"))
    assert (result.decision, result.matches) == ("clear", ())


def test_empty_after_normalisation_is_clear(matcher: Matcher) -> None:
    assert matcher.screen(ScreenRequest("...")).decision == "clear"


def test_entity_type_filter_excludes_other_types(matcher: Matcher) -> None:
    query = "Northstar Shipping Company"
    assert matcher.screen(ScreenRequest(query)).decision == "hit"
    assert matcher.screen(ScreenRequest(query, type="person")).decision == "clear"


def test_matching_birth_year_and_country_raise_the_score(matcher: Matcher) -> None:
    bare = matcher.screen(ScreenRequest("Boris Ivanovich Karelyn")).matches[0]
    agreed = matcher.screen(ScreenRequest("Boris Ivanovich Karelyn", 1961, "ru")).matches[0]
    assert (agreed.dob_match, agreed.country_match) == (True, True)
    assert agreed.score > bare.score
    assert (bare.dob_match, bare.country_match) == (None, None)


def test_disagreeing_identifiers_keep_a_common_name_at_review_not_hit() -> None:
    config = MatcherConfig(dob_disagree=0.1, country_disagree=0.05)
    gentle = Matcher(ENTRIES, config)
    exact = gentle.screen(ScreenRequest("Mohammed Hassan"))
    assert exact.decision == "hit"
    wrong = gentle.screen(ScreenRequest("Mohammed Hassan", 1999, "GB"))
    assert wrong.decision == "review"
    top = next(m for m in wrong.matches if m.entry_id == "T:4")
    assert (top.dob_match, top.country_match) == (False, False)
    assert top.score == pytest.approx(exact.top_score - 0.1 - 0.05)


def test_default_penalty_for_a_wrong_birth_year_clears_even_an_exact_name(matcher: Matcher) -> None:
    config = MatcherConfig()
    assert 1.0 - config.dob_disagree < config.review
    assert matcher.screen(ScreenRequest("Anatoly Verhoeven", 1999)).decision == "clear"


def test_an_entry_without_a_birth_year_is_not_penalised_for_one(matcher: Matcher) -> None:
    unlisted = matcher.screen(ScreenRequest("Northstar Shipping Company", 1999)).matches[0]
    assert unlisted.dob_match is None
    assert unlisted.score == matcher.screen(ScreenRequest("Northstar Shipping Company")).top_score


def test_weak_alias_scores_below_the_same_text_as_a_primary_name() -> None:
    weak = Matcher(
        [make_entry("W:1", "Zed Quarrington Holt", ("Quarry",))], MatcherConfig()
    ).screen(ScreenRequest("Quarry"))
    strong = Matcher([make_entry("W:2", "Quarry")], MatcherConfig()).screen(ScreenRequest("Quarry"))
    assert weak.matches[0].matched_kind == "weak_alias"
    assert weak.top_score == pytest.approx(strong.top_score * MatcherConfig().weak_alias_factor)


def test_at_most_ten_matches_are_returned() -> None:
    crowd = [make_entry(f"C:{i:02d}", "Jane Marlowe") for i in range(MAX_MATCHES + 5)]
    result = Matcher(crowd, MatcherConfig()).screen(ScreenRequest("Jane Marlowe"))
    assert len(result.matches) == MAX_MATCHES
    assert [m.entry_id for m in result.matches] == [f"C:{i:02d}" for i in range(MAX_MATCHES)]


def test_scores_stay_inside_the_unit_interval(matcher: Matcher) -> None:
    result = matcher.screen(ScreenRequest("Boris Ivanovich Karelin", 1961, "RU"))
    assert all(0.0 <= m.score <= 1.0 for m in result.matches)
    assert result.top_score == 1.0


def test_config_survives_a_json_round_trip() -> None:
    config = MatcherConfig(weight_jaro_winkler=0.6, review=0.77, hit=0.9, candidate_limit=99)
    assert config_from_json(config_to_json(config)) == config


def test_index_file_round_trips_entries_and_changes_version_with_config(tmp_path: Path) -> None:
    data = SanctionsData("", "2026-12-02", "2026-12-01", ENTRIES, MatcherConfig())
    first = write_index(data, tmp_path / "a.json")
    second = write_index(
        SanctionsData("", "2026-12-02", "2026-12-01", ENTRIES, MatcherConfig(hit=0.95)),
        tmp_path / "b.json",
    )
    loaded = read_index(tmp_path / "a.json")
    assert loaded.entries == ENTRIES
    assert loaded.config == MatcherConfig()
    assert loaded.version == first.version
    assert first.version.startswith("2026-12-02+2026-12-01+")
    assert first.version != second.version


def test_name_variants_are_stored_normalised_the_same_way_the_matcher_normalises() -> None:
    for entry in ENTRIES:
        for name in entry.names:
            assert name.normalised == normalise_name(name.value)


def test_common_name_groups_ignore_token_order_and_need_three_holders() -> None:
    assert common_name_groups(ENTRIES) == {}
    groups = common_name_groups([*ENTRIES, make_entry("T:7", "Mohammed Hassan")])
    assert list(groups) == ["hassan mohammed"]
    assert [e.id for e in groups["hassan mohammed"]] == ["T:4", "T:5", "T:7"]


def test_pool_withholds_a_name_when_any_holder_has_no_identifier() -> None:
    assert build_pool([*ENTRIES, make_entry("T:7", "Mohammed Hassan")]) == []


def test_pool_items_pair_one_holders_birth_year_with_its_country() -> None:
    holders = [
        make_entry("P:1", "Hassan Mohammed", (), (1960,), ("IQ",)),
        make_entry("P:2", "Mohammed Hassan", (), (1971,), ("SY",)),
        make_entry("P:3", "Ali Hassan Mohammed", ("Mohammed Hassan",), (1982,), ("YE",)),
    ]
    pool = build_pool(holders)
    assert {(i["dobYear"], i["country"]) for i in pool} == {
        (1960, "IQ"),
        (1971, "SY"),
        (1982, "YE"),
    }
    assert all(set(i) == {"name", "dobYear", "country"} for i in pool)
