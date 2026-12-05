"""Field-weighted BM25: index construction, scoring against a hand-written formula, phrase terms,
query planning, the confidence measure and the tie rule."""

from __future__ import annotations

import math
from datetime import date

import pytest

from claimscope.law.acts import ATTRIBUTION, LICENCE
from claimscope.law.bm25 import INDEX_VERSION, SCORE_RESOLUTION, Bm25Engine, build_index
from claimscope.law.config import BASELINE, TUNED, FieldWeights, RetrievalConfig
from claimscope.law.models import LawChunk, LawIndex
from claimscope.law.query import phrase_terms, plan_query
from claimscope.law.tokens import tokenize

PLAIN = RetrievalConfig(FieldWeights(act=0, path=1, heading=1, body=1), 1.5, 0.75, 0.0)
WEIGHTED = RetrievalConfig(FieldWeights(act=1, path=2, heading=3, body=1), 1.2, 0.5, 1.0)


def make(position: int, heading: str, text: str, path: tuple[str, ...] = ()) -> LawChunk:
    return LawChunk(
        id=f"ukpga-2006-35:s.{position}",
        actId="ukpga-2006-35",
        actTitle="Fraud Act 2006",
        citation=f"Fraud Act 2006, s.{position}",
        path=path,
        heading=heading,
        text=text,
        url=f"https://www.legislation.gov.uk/ukpga/2006/35/section/{position}",
        retrievedOn=date(2026, 6, 1),
    )


def engine(chunks: list[LawChunk], config: RetrievalConfig) -> Bm25Engine:
    return Bm25Engine(build_index(chunks, "2026-06-01T00:00:00Z", config), config.phrase_weight)


CHUNKS = [
    make(1, "Fraud", "insurer pays claim", ("Part 1 Offences",)),
    make(2, "Claims", "insurer insurer insurer refuses claim and pays nothing at all today"),
    make(3, "Alpha", "garage repairs the vehicle"),
    make(4, "Beta", "garage repairs the vehicle"),
]
INDEX = build_index(CHUNKS, "2026-06-01T00:00:00Z", PLAIN)
ENGINE = Bm25Engine(INDEX, PLAIN.phrase_weight)


def expected_score(term_frequency: int, document: int, document_frequency: int) -> float:
    n = len(CHUNKS)
    idf = math.log(1 + (n - document_frequency + 0.5) / (document_frequency + 0.5))
    k1, b = INDEX.params.k1, INDEX.params.b
    norm = k1 * (1 - b + b * INDEX.doc_lengths[document] / INDEX.avg_doc_length)
    return idf * term_frequency * (k1 + 1) / (term_frequency + norm)


def test_weighted_index_counts_each_field_with_its_weight() -> None:
    index = build_index(CHUNKS, "2026-06-01T00:00:00Z", WEIGHTED)
    chunk = CHUNKS[0]
    weights = WEIGHTED.weights
    words = (
        weights.act * len(tokenize(chunk.act_title))
        + weights.path * len(tokenize(" ".join(chunk.path)))
        + weights.heading * len(tokenize(chunk.heading))
        + weights.body * len(tokenize(chunk.text))
    )
    assert index.doc_lengths[0] == words
    # "fraud" is in the Act title (weight 1) and the heading (weight 3) of chunk 0, only the title
    # of the others.
    assert dict(index.postings["fraud"]) == {0: 4, 1: 1, 2: 1, 3: 1}
    # A breadcrumb word counts twice, a body word once.
    assert dict(index.postings["offenc"]) == {0: 2}
    assert dict(index.postings["claim"]) == {0: 1, 1: 1 * weights.heading + 1}


def test_phrase_terms_add_to_frequency_but_not_to_length_and_never_cross_fields() -> None:
    index = build_index(CHUNKS, "2026-06-01T00:00:00Z", WEIGHTED)
    assert dict(index.postings["insur_pai"]) == {0: 1}
    assert dict(index.postings["pai_claim"]) == {0: 1}
    assert "fraud_insur" not in index.postings  # heading "Fraud" then body "insurer ..."
    # The phrase weight is a query-side setting: the index stores pairs whatever its value.
    assert "insur_pai" in INDEX.postings
    # Chunk 2 has pairs (garag_repair, repair_vehicl, ...) but its length counts words only.
    assert index.doc_lengths[2] == (
        len(tokenize("Fraud Act 2006"))
        + 3 * len(tokenize("Alpha"))
        + len(tokenize("garage repairs the vehicle"))
    )


def test_index_records_params_postings_and_provenance() -> None:
    assert (INDEX.version, INDEX.doc_count) == (INDEX_VERSION, 4)
    assert (INDEX.params.k1, INDEX.params.b) == (1.5, 0.75)
    assert INDEX.avg_doc_length == sum(INDEX.doc_lengths) / 4
    assert list(INDEX.postings) == sorted(INDEX.postings)
    assert INDEX.postings["insur"] == ((0, 1), (1, 3))
    assert [(a.act_id, a.licence) for a in INDEX.acts] == [("ukpga-2006-35", LICENCE)]
    assert "legislation.gov.uk" in ATTRIBUTION
    assert BASELINE.phrase_weight == 0.0
    assert TUNED.weights.heading > TUNED.weights.body


def test_idf_is_the_robertson_form_and_stays_positive() -> None:
    assert ENGINE.idf(1) == pytest.approx(math.log(1 + 3.5 / 1.5))
    assert ENGINE.idf(4) > 0


def test_scores_match_the_formula_and_rank_by_term_frequency_and_length() -> None:
    hits = ENGINE.search("insurer")
    assert [h.doc for h in hits] == [1, 0]
    assert hits[0].score == pytest.approx(expected_score(3, 1, 2))
    assert hits[1].score == pytest.approx(expected_score(1, 0, 2))


def test_multiple_terms_add_and_repeated_query_words_count_once() -> None:
    both = ENGINE.search("insurer claim")
    # Chunk 1's heading "Claims" is indexed too, so "claim" occurs twice there.
    assert both[0].score == pytest.approx(
        expected_score(3, 1, 2) + expected_score(2, 1, 2), rel=1e-12
    )
    assert ENGINE.search("insurer insurer insurer")[0].score == ENGINE.search("insurer")[0].score


def test_a_heading_match_outranks_a_body_match_only_when_the_heading_is_boosted() -> None:
    chunks = [
        make(1, "Misc", "garage repairs"),
        make(2, "Garage", "vehicle repairs"),
    ]
    flat = engine(chunks, PLAIN)
    boosted = engine(chunks, RetrievalConfig(FieldWeights(0, 1, 6, 1), 1.5, 0.75, 0.0))
    assert [h.doc for h in flat.search("garage")] == [0, 1]  # equal scores, earlier chunk first
    assert [h.doc for h in boosted.search("garage")] == [1, 0]


def test_a_phrase_match_outranks_the_same_words_apart_only_with_a_phrase_weight() -> None:
    chunks = [
        make(1, "Misc", "false made representation"),
        make(2, "Misc", "false representation made"),
    ]
    off = engine(chunks, PLAIN)
    on = engine(chunks, RetrievalConfig(FieldWeights(0, 1, 1, 1), 1.5, 0.75, 1.0))
    assert [h.doc for h in off.search("false representation")] == [0, 1]
    assert [h.doc for h in on.search("false representation")] == [1, 0]


def test_query_plan_lists_words_then_adjacent_pairs_without_repeats() -> None:
    plan = plan_query("fraud by false representation, fraud", 0.5)
    assert [(p.term, p.weight) for p in plan] == [
        ("fraud", 1.0),
        ("fals", 1.0),
        ("represent", 1.0),
        ("fraud_fals", 0.5),
        ("fals_represent", 0.5),
        ("represent_fraud", 0.5),
    ]
    assert [p.term for p in plan_query("fraud false", 0.0)] == ["fraud", "fals"]
    assert plan_query("the of and", 1.0) == []
    assert phrase_terms(["a1", "b2", "a1"]) == ["a1_b2", "b2_a1"]
    assert phrase_terms(["solo"]) == []


def test_confidence_is_the_top_score_over_the_strongest_single_term() -> None:
    single = ENGINE.search_detailed("insurer")
    assert single.strongest == pytest.approx(ENGINE.idf(2) * (INDEX.params.k1 + 1))
    assert single.confidence == pytest.approx(single.top_score / single.strongest)
    assert 0 < single.confidence < 1
    both = ENGINE.search_detailed("insurer claim")
    assert both.confidence > single.confidence
    nothing = ENGINE.search_detailed("zzzunknown")
    assert (nothing.top_score, nothing.strongest, nothing.confidence) == (0.0, 0.0, 0.0)


def test_ties_go_to_the_earlier_chunk_and_k_limits_the_result() -> None:
    hits = ENGINE.search("garage")
    assert [h.doc for h in hits] == [2, 3]
    assert hits[0].score == hits[1].score
    assert [h.doc for h in ENGINE.search("garage", 1)] == [2]


def test_scores_that_agree_to_one_part_in_a_billion_count_as_tied() -> None:
    # Chunk 1 is a hair shorter, so its raw score is higher by about 1e-12: a rounding artefact.
    near = INDEX.model_copy(
        update={
            "doc_count": 2,
            "avg_doc_length": 100.0,
            "doc_lengths": (100, 99.9999999999),
            "postings": {"fraud": ((0, 1), (1, 1))},
        }
    )
    assert isinstance(near, LawIndex)
    hits = Bm25Engine(near, 0.0).search("fraud")
    assert hits[1].score > hits[0].score
    assert abs(hits[1].score - hits[0].score) * SCORE_RESOLUTION < 1
    assert [h.doc for h in hits] == [0, 1]


@pytest.mark.parametrize("query", ["", "the of and", "zzzunknown", "a"])
def test_queries_with_no_known_term_return_nothing(query: str) -> None:
    assert ENGINE.search(query) == []


def test_stemming_connects_inflected_forms() -> None:
    assert [h.doc for h in ENGINE.search("insured claims")][:2] == [1, 0]
