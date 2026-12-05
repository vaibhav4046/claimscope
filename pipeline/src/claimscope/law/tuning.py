"""Choose the retrieval configuration by coordinate search on the tune split.

The search starts from BASELINE and, for each setting in turn, tries every value on its grid with
the others held fixed, keeping a change only when it raises mean reciprocal rank on the tune
questions by more than rounding noise. It repeats until a full pass changes nothing or
MAX_ROUNDS passes are done. The held-out questions are never ranked here. Coordinate search is a
local optimum, not a global one, and with about 150 tune questions small differences in MRR are
within noise; the held-out numbers are what to trust.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace

from claimscope.law.bm25 import Bm25Engine, build_index
from claimscope.law.config import BASELINE, RetrievalConfig
from claimscope.law.evaluation import (
    QuestionResult,
    answerable,
    is_held_out,
    mean_reciprocal_rank,
    rank_questions,
)
from claimscope.law.models import EvalQuestion, LawChunk

GRIDS: dict[str, tuple[float, ...]] = {
    "act": (0, 1, 2, 3),
    "path": (0, 1, 2),
    "heading": (1, 2, 3, 4, 5, 6, 8, 10),
    "body": (1, 2),
    "k1": (0.6, 0.9, 1.2, 1.5, 1.8, 2.2, 3.0),
    "b": (0.3, 0.5, 0.65, 0.75, 0.9, 1.0),
    "phrase_weight": (0.0, 0.25, 0.5, 1.0, 2.0),
}
SETTERS: dict[str, Callable[[RetrievalConfig, float], RetrievalConfig]] = {
    "act": lambda c, v: replace(c, weights=replace(c.weights, act=int(v))),
    "path": lambda c, v: replace(c, weights=replace(c.weights, path=int(v))),
    "heading": lambda c, v: replace(c, weights=replace(c.weights, heading=int(v))),
    "body": lambda c, v: replace(c, weights=replace(c.weights, body=int(v))),
    "k1": lambda c, v: replace(c, k1=v),
    "b": lambda c, v: replace(c, b=v),
    "phrase_weight": lambda c, v: replace(c, phrase_weight=v),
}
MAX_ROUNDS = 3
MIN_GAIN = 1e-9


@dataclass(frozen=True)
class Tuned:
    config: RetrievalConfig
    tune_mrr: float
    evaluations: int


def options(config: RetrievalConfig, name: str) -> list[RetrievalConfig]:
    """Every configuration that differs from ``config`` in the setting ``name`` only."""
    made = [SETTERS[name](config, value) for value in GRIDS[name]]
    return [option for option in made if option != config]


def rank_with(
    config: RetrievalConfig, chunks: list[LawChunk], questions: list[EvalQuestion]
) -> list[QuestionResult]:
    """Rank ``questions`` with an engine built from scratch under ``config``."""
    index = build_index(chunks, "tuning", config)
    return rank_questions(Bm25Engine(index, config.phrase_weight), chunks, questions)


def tune_mrr(
    config: RetrievalConfig, chunks: list[LawChunk], tune_questions: list[EvalQuestion]
) -> float:
    return mean_reciprocal_rank(answerable(rank_with(config, chunks, tune_questions)))


def tune(
    chunks: list[LawChunk], questions: list[EvalQuestion], start: RetrievalConfig = BASELINE
) -> Tuned:
    tune_questions = [q for q in questions if not is_held_out(q.id) and q.answerable]
    scores: dict[RetrievalConfig, float] = {start: tune_mrr(start, chunks, tune_questions)}
    current = start
    for _ in range(MAX_ROUNDS):
        before = current
        for name in GRIDS:
            for option in options(current, name):
                if option not in scores:
                    scores[option] = tune_mrr(option, chunks, tune_questions)
                if scores[option] > scores[current] + MIN_GAIN:
                    current = option
        if current == before:
            break
    return Tuned(current, scores[current], len(scores))
