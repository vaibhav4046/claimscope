"""The committed evaluation question set: its shape, its investigator share and the split."""

from __future__ import annotations

from pydantic import TypeAdapter

from claimscope.law.build import EVAL_PATH
from claimscope.law.evaluation import is_held_out
from claimscope.law.models import EvalQuestion


def committed_questions() -> list[EvalQuestion]:
    return TypeAdapter(list[EvalQuestion]).validate_json(EVAL_PATH.read_text(encoding="utf-8"))


def test_the_committed_question_set_has_the_required_shape() -> None:
    questions = committed_questions()
    kinds = [q.kind for q in questions]
    assert {kind: kinds.count(kind) for kind in sorted(set(kinds))} == {
        "investigator": 131,
        "keyword": 32,
        "out_of_scope": 85,
        "paraphrase": 50,
        "scenario": 30,
    }
    assert len({q.id for q in questions}) == len({q.question for q in questions}) == len(questions)
    assert all(q.answerable == (q.kind != "out_of_scope") for q in questions)
    assert all(len(q.question) >= 3 for q in questions)


def test_at_least_half_of_the_answerable_questions_are_investigator_phrased() -> None:
    scored = [q for q in committed_questions() if q.answerable]
    investigator = sum(q.kind == "investigator" for q in scored)
    assert investigator / len(scored) >= 0.5
    needs_evidence = [q for q in scored if q.kind in ("investigator", "keyword")]
    assert all(q.evidence for q in needs_evidence)


def test_every_kind_is_split_about_two_to_one_between_tune_and_held_out() -> None:
    questions = committed_questions()
    for kind in sorted({q.kind for q in questions}):
        group = [q for q in questions if q.kind == kind]
        share = sum(is_held_out(q.id) for q in group) / len(group)
        assert 0.2 < share < 0.45, (kind, share)
