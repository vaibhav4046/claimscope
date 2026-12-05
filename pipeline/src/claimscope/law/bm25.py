"""Field-weighted BM25 index construction and the reference scorer.

web/lib/law/search.ts re-implements ``Bm25Engine.search_detailed`` operation for operation: the
same term order, the same accumulation order and the same tie rule, so both return the same
ranking. Scores can differ in the last bits because ``log`` is implemented per runtime, which is
why ranking compares scores at 1e-9 resolution (below) and the parity test compares scores with a
tolerance.

Ranking rule: higher score first. Scores that agree to 1e-9 count as tied and the earlier chunk
(lower position in law_chunks.json) wins. Without that resolution a one-bit difference between
Python and JavaScript could swap two chunks whose scores are mathematically equal.
"""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass
from functools import cache

from claimscope.law.acts import ACTS, LICENCE
from claimscope.law.config import TUNED, FieldWeights, RetrievalConfig
from claimscope.law.models import ActRef, Bm25Params, LawChunk, LawIndex
from claimscope.law.query import PlanTerm, phrase_terms, plan_query
from claimscope.law.tokens import tokenize

INDEX_VERSION = "bm25f-phrase-1"
SCORE_RESOLUTION = 1e9


@dataclass(frozen=True)
class FieldTokens:
    act: tuple[str, ...]
    path: tuple[str, ...]
    heading: tuple[str, ...]
    body: tuple[str, ...]


@cache
def field_tokens(chunk: LawChunk) -> FieldTokens:
    """Index terms of each part of a provision, cached because tuning rebuilds the index often."""
    return FieldTokens(
        act=tuple(tokenize(chunk.act_title)),
        path=tuple(tokenize(" ".join(chunk.path))),
        heading=tuple(tokenize(chunk.heading)),
        body=tuple(tokenize(chunk.text)),
    )


def weighted_terms(fields: FieldTokens, weights: FieldWeights) -> tuple[Counter[str], int]:
    """Weighted frequency of every word and word pair, and the weighted length in words.

    Pairs are formed inside one part only, so a pair never spans a heading and its body. Pairs
    add to the frequencies but not to the length: the length stays a count of words.
    """
    parts = (
        (fields.act, weights.act),
        (fields.path, weights.path),
        (fields.heading, weights.heading),
        (fields.body, weights.body),
    )
    frequencies: Counter[str] = Counter()
    length = 0
    for tokens, weight in parts:
        if weight == 0:
            continue
        length += weight * len(tokens)
        for term, count in Counter((*tokens, *phrase_terms(tokens))).items():
            frequencies[term] += weight * count
    return frequencies, length


def build_index(chunks: list[LawChunk], built_at: str, config: RetrievalConfig = TUNED) -> LawIndex:
    postings: dict[str, list[tuple[int, int]]] = {}
    lengths: list[int] = []
    for position, chunk in enumerate(chunks):
        frequencies, length = weighted_terms(field_tokens(chunk), config.weights)
        lengths.append(length)
        for term, frequency in frequencies.items():
            postings.setdefault(term, []).append((position, frequency))
    present = {chunk.act_id: chunk.act_title for chunk in chunks}
    return LawIndex(
        version=INDEX_VERSION,
        builtAt=built_at,
        params=Bm25Params(k1=config.k1, b=config.b),
        docCount=len(chunks),
        avgDocLength=sum(lengths) / len(lengths),
        docLengths=tuple(lengths),
        postings={term: tuple(postings[term]) for term in sorted(postings)},
        acts=tuple(
            ActRef(actId=spec.act_id, title=present[spec.act_id], url=spec.url, licence=LICENCE)
            for spec in ACTS
            if spec.act_id in present
        ),
    )


@dataclass(frozen=True)
class Scored:
    doc: int
    score: float


@dataclass(frozen=True)
class SearchResult:
    """The full ranking plus what the abstain gate needs.

    ``strongest`` is the most any single query term (word or word pair) in the index could add
    to a score, reached when its frequency saturates. ``confidence`` is the top score in units of
    that, so a one-word query and a long question are judged on the same scale: 1 means the best
    chunk matches as well as a saturated best term, and more terms matching push it above 1.
    Dividing by the sum over all terms instead was tried and rejected: long questions are then
    diluted by generic words and the gate stops separating answerable from out-of-scope.
    """

    ranked: tuple[Scored, ...]
    strongest: float

    @property
    def top_score(self) -> float:
        return self.ranked[0].score if self.ranked else 0.0

    @property
    def confidence(self) -> float:
        return self.top_score / self.strongest if self.strongest > 0 else 0.0


class Bm25Engine:
    def __init__(self, index: LawIndex, phrase_weight: float = TUNED.phrase_weight) -> None:
        self._index = index
        self._phrase_weight = phrase_weight

    def idf(self, document_frequency: int) -> float:
        n = self._index.doc_count
        return math.log(1 + (n - document_frequency + 0.5) / (document_frequency + 0.5))

    def _gain_table(self, plan: list[PlanTerm]) -> tuple[dict[int, float], float]:
        """Score of every matching chunk, and the strongest single-term ceiling."""
        index = self._index
        k1, b = index.params.k1, index.params.b
        scores: dict[int, float] = {}
        strongest = 0.0
        for item in plan:
            posting = index.postings.get(item.term)
            if posting is None:
                continue
            scale = item.weight * self.idf(len(posting))
            strongest = max(strongest, scale * (k1 + 1))
            for doc, frequency in posting:
                norm = k1 * (1 - b + b * index.doc_lengths[doc] / index.avg_doc_length)
                gain = scale * (frequency * (k1 + 1)) / (frequency + norm)
                scores[doc] = scores.get(doc, 0.0) + gain
        return scores, strongest

    def search_detailed(self, query: str) -> SearchResult:
        """Every chunk with a positive score, best first, plus what the gate needs."""
        scores, strongest = self._gain_table(plan_query(query, self._phrase_weight))
        ranked = sorted(
            scores.items(),
            key=lambda item: (-math.floor(item[1] * SCORE_RESOLUTION + 0.5), item[0]),
        )
        return SearchResult(tuple(Scored(doc, score) for doc, score in ranked), strongest)

    def search(self, query: str, k: int | None = None) -> list[Scored]:
        return list(self.search_detailed(query).ranked[:k])
