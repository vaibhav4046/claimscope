"""Turn query text into the weighted terms that are scored.

web/lib/law/search.ts (planQuery) repeats this. Every distinct index term of the query comes
first, in order of first occurrence, with weight 1. Then come the distinct pairs of adjacent
terms, joined by an underscore, with the phrase weight. Adjacent means next to each other once
stopwords and one-letter words are gone, so "fraud by false representation" yields the pairs
fraud_fals and fals_represent. The underscore cannot clash with a word: tokens are letters and
digits only.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise

from claimscope.law.tokens import tokenize


@dataclass(frozen=True)
class PlanTerm:
    term: str
    weight: float


def phrase_terms(tokens: Sequence[str]) -> list[str]:
    """Pairs of adjacent index terms, repeats kept, as they are stored in the index."""
    return [f"{first}_{second}" for first, second in pairwise(tokens)]


def plan_query(text: str, phrase_weight: float) -> list[PlanTerm]:
    tokens = tokenize(text)
    plan = [PlanTerm(term, 1.0) for term in dict.fromkeys(tokens)]
    if phrase_weight > 0:
        plan.extend(PlanTerm(term, phrase_weight) for term in dict.fromkeys(phrase_terms(tokens)))
    return plan
