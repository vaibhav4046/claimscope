"""Fixture that proves the TypeScript retriever behaves like this reference.

web/tests/law.test.ts replays it. It holds the stopword list, the phrase weight, the gate
threshold and rescue confidence, the index term of every distinct word in the corpus and the
evaluation questions (plus suffixed variants to exercise stemmer rules the corpus does not
reach), and for a set of queries the tokens, the planned terms with their weights, the top five
chunks with their scores, the confidence and whether search abstains.
"""

from __future__ import annotations

import random

from claimscope.law.bm25 import Bm25Engine
from claimscope.law.models import EvalQuestion, LawChunk
from claimscope.law.query import plan_query
from claimscope.law.tokens import STOPWORDS, token_for, tokenize, words

SEED = 20260101
WINDOW_QUERIES = 120
VARIANT_SUFFIXES = ("s", "ing", "ed", "ation", "ly", "ness", "ment", "ize")
VARIANT_STRIDE = 4
EDGE_QUERIES = (
    "",
    "the of and",
    "a",
    "FRAUD",
    "Section 2!!!",
    "339ZB",
    "GBP 10,000 limit",
    "insurer's duty to pay",
    "Money-laundering offences",
    "fraud fraud fraud",
    "false false representation",
    "tipping off the customer",
    "the fraud by the false representation of the insured",
    "na" + chr(0xEF) + "ve repr" + chr(0xE9) + "sentation",
)


def _vocabulary(chunks: list[LawChunk], questions: list[EvalQuestion]) -> list[str]:
    texts = [
        " ".join((chunk.act_title, *chunk.path, chunk.heading, chunk.text)) for chunk in chunks
    ] + [item.question for item in questions]
    return sorted({word.lower() for text in texts for word in words(text)})


def _variants(vocabulary: list[str]) -> list[str]:
    alphabetic = [word for word in vocabulary if word.isalpha()]
    made = {word + suffix for word in alphabetic[::VARIANT_STRIDE] for suffix in VARIANT_SUFFIXES}
    return sorted(made - set(vocabulary))


def _window_queries(chunks: list[LawChunk]) -> list[str]:
    rng = random.Random(SEED)
    queries: list[str] = []
    for position in rng.sample(range(len(chunks)), WINDOW_QUERIES):
        tokens = chunks[position].text.split()
        length = rng.randint(4, 8)
        start = rng.randint(0, max(0, len(tokens) - length))
        queries.append(" ".join(tokens[start : start + length]))
    return queries


def build_golden(
    chunks: list[LawChunk],
    engine: Bm25Engine,
    questions: list[EvalQuestion],
    *,
    abstain_score: float,
    phrase_weight: float,
    rescue: float,
) -> dict[str, object]:
    vocabulary = _vocabulary(chunks, questions)
    queries = [item.question for item in questions] + _window_queries(chunks) + list(EDGE_QUERIES)
    records: list[dict[str, object]] = []
    for query in queries:
        found = engine.search_detailed(query)
        records.append(
            {
                "query": query,
                "tokens": tokenize(query),
                "plan": [[item.term, item.weight] for item in plan_query(query, phrase_weight)],
                "top": [[chunks[hit.doc].id, hit.score] for hit in found.ranked[:5]],
                "topScore": found.top_score,
                "confidence": found.confidence,
                "abstained": found.top_score < abstain_score and found.confidence < rescue,
            }
        )
    return {
        "stopwords": sorted(STOPWORDS),
        "abstainScore": abstain_score,
        "phraseWeight": phrase_weight,
        "rescueConfidence": rescue,
        "stems": [[word, token_for(word)] for word in vocabulary + _variants(vocabulary)],
        "queries": records,
    }
