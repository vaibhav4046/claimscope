"""Evaluation maths, the tune/held-out split, the abstain gate, tuning, question-file validation
and the committed question set."""

from __future__ import annotations

import json
import math
from datetime import date
from pathlib import Path

import pytest
from pydantic import TypeAdapter

from claimscope.law.bm25 import Bm25Engine, build_index
from claimscope.law.build import CHUNKS_PATH, EVAL_PATH, GOLDEN_PATH
from claimscope.law.config import GATE_TOLERANCE, RESCUE_CONFIDENCE, TUNED
from claimscope.law.evaluation import (
    HELD_OUT_DIVISOR,
    QuestionResult,
    answerable,
    check_evidence,
    choose_gate_threshold,
    fit_gate,
    gate_report,
    is_held_out,
    kind_table,
    load_questions,
    mean_reciprocal_rank,
    overlap_by_kind,
    split_results,
    summarise,
)
from claimscope.law.golden import build_golden
from claimscope.law.models import EvalQuestion, LawChunk
from claimscope.law.tuning import GRIDS, MIN_GAIN, options, rank_with, tune_mrr

IDS = {"a:s.1", "a:s.2", "a:s.3"}
NO_RESCUE = math.inf


def question(
    item_id: str,
    kind: str = "paraphrase",
    gold: tuple[str, ...] = ("a:s.1",),
    *,
    answerable: bool = True,
) -> EvalQuestion:
    return EvalQuestion.model_validate(
        {
            "id": item_id,
            "kind": kind,
            "question": f"q {item_id}",
            "goldChunkIds": gold,
            "answerable": answerable,
        }
    )


def result(
    item: EvalQuestion, ranked: tuple[str, ...], score: float = 5.0, confidence: float = 1.0
) -> QuestionResult:
    return QuestionResult(item, ranked, score, confidence)


def out_of_scope(item_id: str, score: float, confidence: float = 0.5) -> QuestionResult:
    return result(
        question(item_id, "out_of_scope", (), answerable=False), ("a:s.1",), score, confidence
    )


def answered_at(item_id: str, score: float, confidence: float = 0.5) -> QuestionResult:
    return result(question(item_id), ("a:s.1",), score, confidence)


def write(tmp_path: Path, items: list[dict[str, object]]) -> Path:
    path = tmp_path / "questions.json"
    path.write_text(json.dumps(items), encoding="utf-8")
    return path


def item(item_id: str, kind: str, gold: list[str], *, answerable: bool) -> dict[str, object]:
    return {
        "id": item_id,
        "kind": kind,
        "question": "q?",
        "goldChunkIds": gold,
        "answerable": answerable,
    }


def chunk(chunk_id: str, heading: str, text: str) -> LawChunk:
    return LawChunk(
        id=chunk_id,
        actId="ukpga-2006-35",
        actTitle="Fraud Act 2006",
        citation="Fraud Act 2006, s.1",
        path=(),
        heading=heading,
        text=text,
        url="https://www.legislation.gov.uk/ukpga/2006/35/section/1",
        retrievedOn=date(2026, 6, 1),
    )


@pytest.mark.parametrize(
    ("question_id", "expected"),
    [
        ("p03", True),
        ("s06", True),
        ("i009", True),
        ("k015", True),
        ("o21", True),
        ("i102", True),
        ("p01", False),
        ("s02", False),
        ("i101", False),
        ("k016", False),
        ("o20", False),
    ],
)
def test_held_out_is_decided_by_the_number_at_the_end_of_the_id(
    question_id: str, expected: bool
) -> None:
    assert HELD_OUT_DIVISOR == 3
    assert is_held_out(question_id) is expected


def test_an_id_without_a_trailing_number_is_rejected() -> None:
    with pytest.raises(ValueError, match="does not end in a number"):
        is_held_out("alpha")


def test_split_keeps_file_order_and_loses_nothing() -> None:
    results = [result(question(f"p{n:02d}"), ()) for n in range(1, 10)]
    tune, held = split_results(results)
    assert [r.question.id for r in held] == ["p03", "p06", "p09"]
    assert [r.question.id for r in tune] == ["p01", "p02", "p04", "p05", "p07", "p08"]


def test_kept_means_score_at_threshold_or_confidence_at_rescue() -> None:
    low = out_of_scope("o1", 9.0, 0.4)
    assert not low.kept(10.0, 1.5)
    assert out_of_scope("o2", 10.0, 0.4).kept(10.0, 1.5)
    assert out_of_scope("o3", 1.0, 1.5).kept(10.0, 1.5)
    assert not out_of_scope("o4", 1.0, 1.5).kept(10.0, NO_RESCUE)


def test_threshold_sits_midway_in_the_widest_clean_gap() -> None:
    keep = [answered_at(f"p{n}", score) for n, score in enumerate([10.0, 12.0, 14.0], start=1)]
    reject = [out_of_scope(f"o{n}", score) for n, score in enumerate([2.0, 4.0, 9.0], start=1)]
    assert choose_gate_threshold(keep, reject, NO_RESCUE) == 9.5


def test_threshold_ties_go_to_the_lowest_candidate_so_that_it_abstains_least() -> None:
    keep = [answered_at(f"p{n}", score) for n, score in enumerate([10.0, 12.0, 14.0], start=1)]
    reject = [out_of_scope(f"o{n}", score) for n, score in enumerate([2.0, 4.0, 11.0], start=1)]
    # 7.0 and 11.5 both score 1 + 2/3; the lower one wins.
    assert choose_gate_threshold(keep, reject, NO_RESCUE) == 7.0


def test_a_tolerance_prefers_the_lower_threshold_when_the_scores_are_close() -> None:
    keep = [answered_at(f"p{n}", score) for n, score in enumerate([5.0, 10.0, 10.0, 10.0, 10.0], 1)]
    reject = [out_of_scope(f"o{n}", score) for n, score in enumerate([2.0, 7.0, 7.0, 7.0, 7.0], 1)]
    assert choose_gate_threshold(keep, reject, NO_RESCUE, tolerance=0.0) == 8.5  # score 1.8
    assert choose_gate_threshold(keep, reject, NO_RESCUE, tolerance=0.1) == 8.5
    assert choose_gate_threshold(keep, reject, NO_RESCUE, tolerance=0.7) == 3.5  # score 1.2
    assert 0 < GATE_TOLERANCE < 0.1


def test_rescue_lets_a_low_scoring_but_confident_answer_count_as_kept() -> None:
    keep = [answered_at("p1", 4.0, 2.0), answered_at("p2", 10.0, 1.0)]
    reject = [out_of_scope("o1", 2.0, 0.5), out_of_scope("o2", 5.0, 0.5)]
    # Rescued, p1 no longer pins the threshold at or below 4, so the gate can rise above o2.
    assert choose_gate_threshold(keep, reject, RESCUE_CONFIDENCE) == 7.5
    assert choose_gate_threshold(keep, reject, NO_RESCUE) == 3.0


def test_threshold_needs_both_kinds_of_result() -> None:
    with pytest.raises(ValueError, match="need both"):
        choose_gate_threshold([], [out_of_scope("o1", 1.0)])
    with pytest.raises(ValueError, match="need both"):
        choose_gate_threshold([answered_at("p1", 1.0)], [])


def test_the_gate_is_fitted_on_answered_questions_with_the_gold_in_view_and_out_of_scope_ones() -> (
    None
):
    tune_results = [
        result(question("p1"), ("a:s.1",), 20.0),
        result(question("p2"), ("a:s.2",), 1.0),  # gold missing: not evidence for keeping
        out_of_scope("o1", 3.0),
    ]
    assert fit_gate(tune_results, NO_RESCUE) == 11.5


def test_gate_report_counts_rejections_and_answers_with_the_gold_in_view() -> None:
    results = [
        result(question("p1"), ("a:s.1",), 12.0),
        result(question("p2"), ("a:s.2",), 6.0),
        result(question("p3"), ("a:s.3", "a:s.1"), 2.0, 2.0),  # rescued by confidence
        out_of_scope("o1", 5.0),
        out_of_scope("o2", 15.0),
    ]
    report = gate_report(results, 10.0, RESCUE_CONFIDENCE)
    assert (report.out_of_scope, report.rejected) == (2, 1)
    assert (report.answerable, report.answered) == (3, 2)
    assert (report.gold_in_top5, report.answered_with_gold_in_top5) == (2, 2)
    assert gate_report(results, 10.0, NO_RESCUE).answered == 1


def test_gold_rank_is_one_based_and_none_when_absent() -> None:
    q = question("x", gold=("a:s.2", "a:s.3"))
    assert result(q, ("a:s.1", "a:s.3", "a:s.2")).gold_rank() == 2
    assert result(q, ("a:s.1",)).gold_rank() is None


def test_summary_computes_recall_and_mrr_over_answerable_questions_only() -> None:
    results = [
        result(question("p1"), ("a:s.1", "a:s.2")),
        result(question("p2"), ("a:s.2", "a:s.3", "a:s.1")),
        result(question("p3"), ("a:s.2", "a:s.3", "x", "y", "a:s.1")),
        result(question("s1", "scenario"), ("a:s.2",)),
        out_of_scope("o1", 20.0),
    ]
    summary = summarise(results)
    assert summary.questions == 4
    assert (summary.recall_at_1, summary.recall_at_3, summary.recall_at_5) == (0.25, 0.5, 0.75)
    assert summary.mrr == pytest.approx((1 + 1 / 3 + 1 / 5 + 0) / 4)
    assert [(k.kind, k.n, k.recall_at_5) for k in summary.by_kind] == [
        ("paraphrase", 3, 1.0),
        ("scenario", 1, 0.0),
    ]
    assert kind_table(results)["paraphrase"]["recall@1"] == pytest.approx(1 / 3)


def test_overlap_is_the_share_of_distinct_question_words_found_in_the_gold_chunk() -> None:
    gold = chunk("a:s.1", "Fraud", "garage repairs the vehicle")

    def asked(item_id: str, kind: str, text: str) -> QuestionResult:
        made = EvalQuestion.model_validate(
            {
                "id": item_id,
                "kind": kind,
                "question": text,
                "goldChunkIds": ["a:s.1"],
                "answerable": True,
            }
        )
        return result(made, ("a:s.1",))

    results = [
        asked("i1", "investigator", "garage vehicle zebra"),
        asked("i2", "investigator", "garage"),
        asked("p1", "paraphrase", "zebra giraffe"),
    ]
    shares = overlap_by_kind(results, {"a:s.1": gold})
    assert shares["investigator"] == pytest.approx((2 / 3 + 1) / 2)
    assert shares["paraphrase"] == 0.0


def test_evidence_must_be_verbatim_and_cover_exactly_the_gold_chunks() -> None:
    chunks = [
        chunk("a:s.1", "H", "an insurer must pay within a reasonable time"),
        chunk("a:s.2", "H", "x y"),
    ]
    base = {
        "id": "i1",
        "kind": "investigator",
        "question": "when must the insurer pay",
        "goldChunkIds": ["a:s.1"],
        "answerable": True,
    }

    def checked(evidence: list[dict[str, str]]) -> None:
        check_evidence([EvalQuestion.model_validate({**base, "evidence": evidence})], chunks)

    checked([{"chunk": "a:s.1", "quote": "must pay within a reasonable time"}])
    checked([])  # old items carry no evidence and are not required to
    with pytest.raises(ValueError, match="quote not found"):
        checked([{"chunk": "a:s.1", "quote": "must pay within a reasonable period"}])
    with pytest.raises(ValueError, match="cover exactly the gold chunks"):
        checked([{"chunk": "a:s.2", "quote": "x y"}])


def test_options_vary_one_setting_and_never_repeat_the_current_one() -> None:
    heading = options(TUNED, "heading")
    assert len(heading) == len(GRIDS["heading"]) - 1
    assert all(o.weights.heading != TUNED.weights.heading for o in heading)
    assert all(o.k1 == TUNED.k1 and o.b == TUNED.b for o in heading)
    assert TUNED not in options(TUNED, "k1")


def test_load_questions_accepts_a_consistent_file(tmp_path: Path) -> None:
    path = write(
        tmp_path,
        [
            item("p1", "paraphrase", ["a:s.1"], answerable=True),
            item("o1", "out_of_scope", [], answerable=False),
        ],
    )
    assert [q.id for q in load_questions(path, IDS)] == ["p1", "o1"]


@pytest.mark.parametrize(
    ("items", "message"),
    [
        ([item("p1", "paraphrase", ["a:s.1"], answerable=True)] * 2, "duplicate question id"),
        ([item("p1", "out_of_scope", [], answerable=True)], "contradicts answerable"),
        ([item("p1", "scenario", ["a:s.1"], answerable=False)], "contradicts answerable"),
        ([item("p1", "paraphrase", [], answerable=True)], "gold ids must be present"),
        ([item("o1", "out_of_scope", ["a:s.1"], answerable=False)], "gold ids must be present"),
        ([item("p1", "paraphrase", ["a:s.99"], answerable=True)], "unknown gold chunk ids"),
        ([item("alpha", "paraphrase", ["a:s.1"], answerable=True)], "does not end in a number"),
    ],
)
def test_load_questions_rejects_inconsistent_items(
    tmp_path: Path, items: list[dict[str, object]], message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        load_questions(write(tmp_path, items), IDS)


@pytest.fixture(scope="module")
def built_chunks() -> list[LawChunk]:
    if not CHUNKS_PATH.exists():
        pytest.skip("run `python -m claimscope.law build` first")
    return TypeAdapter(list[LawChunk]).validate_json(CHUNKS_PATH.read_text(encoding="utf-8"))


def test_every_gold_id_exists_and_every_evidence_quote_is_verbatim(
    built_chunks: list[LawChunk],
) -> None:
    questions = load_questions(EVAL_PATH, {c.id for c in built_chunks})
    check_evidence(questions, built_chunks)
    assert sum(q.answerable for q in questions) == 243


def test_the_parity_fixture_is_what_the_current_code_produces(built_chunks: list[LawChunk]) -> None:
    if not GOLDEN_PATH.exists():
        pytest.skip("parity fixture not built")
    engine = Bm25Engine(build_index(built_chunks, "fixed", TUNED), TUNED.phrase_weight)
    questions = load_questions(EVAL_PATH, {c.id for c in built_chunks})
    committed = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
    rebuilt = build_golden(
        built_chunks,
        engine,
        questions,
        abstain_score=committed["abstainScore"],
        phrase_weight=TUNED.phrase_weight,
        rescue=RESCUE_CONFIDENCE,
    )
    assert json.loads(json.dumps(rebuilt)) == committed
    assert len(rebuilt["queries"]) >= 300  # type: ignore[arg-type]


def test_tuned_settings_are_a_local_optimum_on_the_tune_split(
    built_chunks: list[LawChunk],
) -> None:
    questions = load_questions(EVAL_PATH, {c.id for c in built_chunks})
    tune_questions = [q for q in questions if not is_held_out(q.id) and q.answerable]
    best = tune_mrr(TUNED, built_chunks, tune_questions)
    for name in GRIDS:
        for other in options(TUNED, name):
            assert tune_mrr(other, built_chunks, tune_questions) <= best + MIN_GAIN, (name, other)


def test_tune_mrr_is_the_mrr_of_the_tune_half_only(built_chunks: list[LawChunk]) -> None:
    questions = load_questions(EVAL_PATH, {c.id for c in built_chunks})
    tune_half, _ = split_results(rank_with(TUNED, built_chunks, questions))
    tune_questions = [r.question for r in tune_half if r.question.answerable]
    assert tune_mrr(TUNED, built_chunks, tune_questions) == pytest.approx(
        mean_reciprocal_rank(answerable(tune_half))
    )
    assert all(not is_held_out(q.id) for q in tune_questions)
