"""Retrieval evaluation: recall@k, MRR, the tune and held-out split, and the abstain gate.

A question is a hit at rank k when any of its gold chunks is in the top k. Ranking quality is
measured on the unthresholded ranking, so it does not depend on the gate.

Split rule (fixed, by question id): a question is held out when the number at the end of its id
is divisible by 3 (p03, s06, i009, k015, o21 ...). Every weight, k1, b, the phrase weight and the
gate threshold are chosen on the other questions only. Published retrieval metrics are computed on
the held-out questions. Ids are numbered inside each kind, so each kind is split about 2 to 1. The
same provision can have questions on both sides, so held-out is unseen questions, not unseen
provisions.

Gate: search abstains when the top BM25 score is below a threshold and the best chunk does not
reach RESCUE_CONFIDENCE (top score in units of the query's strongest single term, see
SearchResult). The rescue keeps short queries whose raw score is small because they have few
terms. The threshold is the lowest whose true-keep rate plus true-reject rate on the tune split
is within GATE_TOLERANCE of the best. "Keep" means an answerable question whose gold chunk is
in the top five and "reject" means an out-of-scope question. A threshold on confidence alone
was tried and did worse: see the report.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path

from pydantic import TypeAdapter

from claimscope.law.bm25 import Bm25Engine
from claimscope.law.config import GATE_TOLERANCE, RESCUE_CONFIDENCE
from claimscope.law.models import EvalQuestion, EvalSummary, KindRecall, LawChunk
from claimscope.law.tokens import tokenize

CUTOFFS = (1, 3, 5)
HELD_OUT_DIVISOR = 3
_QUESTIONS = TypeAdapter(list[EvalQuestion])
_TRAILING_NUMBER = re.compile(r"\d+$")


@dataclass(frozen=True)
class QuestionResult:
    question: EvalQuestion
    ranked: tuple[str, ...]
    top_score: float
    confidence: float

    def gold_rank(self) -> int | None:
        """1-based rank of the first gold chunk, or None when it is not retrieved at all."""
        for position, chunk_id in enumerate(self.ranked, start=1):
            if chunk_id in self.question.gold_chunk_ids:
                return position
        return None

    def gold_in_top(self, cutoff: int) -> bool:
        rank = self.gold_rank()
        return rank is not None and rank <= cutoff

    def kept(self, threshold: float, rescue: float = RESCUE_CONFIDENCE) -> bool:
        """True when search would answer rather than abstain."""
        return self.top_score >= threshold or self.confidence >= rescue


def is_held_out(question_id: str) -> bool:
    match = _TRAILING_NUMBER.search(question_id)
    if match is None:
        raise ValueError(f"question id {question_id!r} does not end in a number")
    return int(match.group()) % HELD_OUT_DIVISOR == 0


def split_results(
    results: list[QuestionResult],
) -> tuple[list[QuestionResult], list[QuestionResult]]:
    """(tune, held_out) in file order."""
    tune = [r for r in results if not is_held_out(r.question.id)]
    held_out = [r for r in results if is_held_out(r.question.id)]
    return tune, held_out


def load_questions(path: Path, chunk_ids: set[str]) -> list[EvalQuestion]:
    """Read the question file and reject any inconsistency before it can skew a metric."""
    questions = _QUESTIONS.validate_json(path.read_text(encoding="utf-8"))
    seen: set[str] = set()
    for item in questions:
        if item.id in seen:
            raise ValueError(f"duplicate question id {item.id}")
        seen.add(item.id)
        is_held_out(item.id)
        if item.answerable == (item.kind == "out_of_scope"):
            raise ValueError(f"{item.id}: kind {item.kind} contradicts answerable")
        if item.answerable == (not item.gold_chunk_ids):
            raise ValueError(f"{item.id}: gold ids must be present exactly when answerable")
        missing = [cid for cid in item.gold_chunk_ids if cid not in chunk_ids]
        if missing:
            raise ValueError(f"{item.id}: unknown gold chunk ids {missing}")
    return questions


def check_evidence(questions: list[EvalQuestion], chunks: list[LawChunk]) -> None:
    """Every evidence quote must be verbatim in a gold chunk, and cover each gold chunk."""
    text = {chunk.id: chunk.text for chunk in chunks}
    for item in questions:
        if item.evidence and {e.chunk for e in item.evidence} != set(item.gold_chunk_ids):
            raise ValueError(f"{item.id}: evidence must cover exactly the gold chunks")
        for entry in item.evidence:
            if entry.quote not in text[entry.chunk]:
                raise ValueError(f"{item.id}: quote not found in {entry.chunk}: {entry.quote!r}")


def rank_questions(
    engine: Bm25Engine, chunks: list[LawChunk], questions: list[EvalQuestion]
) -> list[QuestionResult]:
    results: list[QuestionResult] = []
    for item in questions:
        found = engine.search_detailed(item.question)
        ranked = tuple(chunks[hit.doc].id for hit in found.ranked)
        results.append(QuestionResult(item, ranked, found.top_score, found.confidence))
    return results


def recall_at(results: list[QuestionResult], cutoff: int) -> float:
    return sum(1 for r in results if r.gold_in_top(cutoff)) / len(results)


def mean_reciprocal_rank(results: list[QuestionResult]) -> float:
    return sum(1 / rank for r in results if (rank := r.gold_rank()) is not None) / len(results)


def answerable(results: list[QuestionResult]) -> list[QuestionResult]:
    return [r for r in results if r.question.answerable]


def summarise(results: list[QuestionResult]) -> EvalSummary:
    """Recall and MRR over the answerable questions, overall and per question kind."""
    scored = answerable(results)
    kinds = sorted({r.question.kind for r in scored})
    return EvalSummary(
        questions=len(scored),
        recallAt1=recall_at(scored, 1),
        recallAt3=recall_at(scored, 3),
        recallAt5=recall_at(scored, 5),
        mrr=mean_reciprocal_rank(scored),
        byKind=tuple(
            KindRecall(
                kind=kind,
                n=len(group := [r for r in scored if r.question.kind == kind]),
                recallAt5=recall_at(group, 5),
            )
            for kind in kinds
        ),
    )


def kind_table(results: list[QuestionResult]) -> dict[str, dict[str, float]]:
    """Recall@1/3/5 and MRR per answerable kind, for the build log and the report."""
    scored = answerable(results)
    table: dict[str, dict[str, float]] = {}
    for kind in sorted({r.question.kind for r in scored}):
        group = [r for r in scored if r.question.kind == kind]
        table[kind] = {f"recall@{k}": recall_at(group, k) for k in CUTOFFS} | {
            "mrr": mean_reciprocal_rank(group)
        }
    return table


def choose_gate_threshold(
    keep: list[QuestionResult],
    reject: list[QuestionResult],
    rescue: float = RESCUE_CONFIDENCE,
    tolerance: float = GATE_TOLERANCE,
) -> float:
    """Lowest score threshold whose keep-plus-reject score is within ``tolerance`` of the best.

    The score is the share of ``keep`` answered plus the share of ``reject`` abstained on.
    Candidates sit midway between neighbouring distinct top scores. With tolerance 0 this is the
    maximiser, ties to the lowest, which abstains least.
    """
    if not keep or not reject:
        raise ValueError("need both answerable and out-of-scope results")
    values = sorted({r.top_score for r in (*keep, *reject)})
    candidates = [(low + high) / 2 for low, high in pairwise(values)]
    scores = [
        sum(r.kept(threshold, rescue) for r in keep) / len(keep)
        + sum(not r.kept(threshold, rescue) for r in reject) / len(reject)
        for threshold in candidates
    ]
    floor = max(scores) - tolerance - 1e-12
    return next(
        threshold for threshold, score in zip(candidates, scores, strict=True) if score >= floor
    )


def fit_gate(tune_results: list[QuestionResult], rescue: float = RESCUE_CONFIDENCE) -> float:
    keep = [r for r in tune_results if r.question.answerable and r.gold_in_top(5)]
    reject = [r for r in tune_results if not r.question.answerable]
    return choose_gate_threshold(keep, reject, rescue)


@dataclass(frozen=True)
class GateReport:
    out_of_scope: int
    rejected: int
    answerable: int
    answered: int
    gold_in_top5: int
    answered_with_gold_in_top5: int


def gate_report(
    results: list[QuestionResult], threshold: float, rescue: float = RESCUE_CONFIDENCE
) -> GateReport:
    """What the gate does on a set of results: rejections, and answers that still hold the gold."""
    scored = answerable(results)
    out_of_scope = [r for r in results if not r.question.answerable]
    kept = [r for r in scored if r.kept(threshold, rescue)]
    return GateReport(
        out_of_scope=len(out_of_scope),
        rejected=sum(1 for r in out_of_scope if not r.kept(threshold, rescue)),
        answerable=len(scored),
        answered=len(kept),
        gold_in_top5=sum(1 for r in scored if r.gold_in_top(5)),
        answered_with_gold_in_top5=sum(1 for r in kept if r.gold_in_top(5)),
    )


def overlap_by_kind(
    results: list[QuestionResult], chunks_by_id: Mapping[str, LawChunk]
) -> dict[str, float]:
    """Mean share of a question's distinct index terms found in its gold chunks, per kind.

    High overlap means the question reuses the provision's own words, which flatters a lexical
    retriever. It is the audit of whether a kind of question was written from the chunk text.
    """
    shares: dict[str, list[float]] = {}
    for r in answerable(results):
        terms = set(tokenize(r.question.question))
        gold_terms: set[str] = set()
        for chunk_id in r.question.gold_chunk_ids:
            chunk = chunks_by_id[chunk_id]
            gold_terms.update(tokenize(f"{chunk.heading} {chunk.text}"))
        if terms:
            shares.setdefault(r.question.kind, []).append(len(terms & gold_terms) / len(terms))
    return {kind: sum(values) / len(values) for kind, values in sorted(shares.items())}
