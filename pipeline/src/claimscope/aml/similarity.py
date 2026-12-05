"""String similarity primitives of the reference matcher (TS twin: web/lib/aml/similarity.ts).

Three signals are computed per query name and candidate name, all on normalised text:
  jaro_winkler  token-aligned Jaro-Winkler: tokens are paired greedily by similarity (each token
                used once) and the pair scores are summed over the larger token count, so a
                dropped or extra token costs score.
  coverage      Dice overlap of the exact token sets, which rewards identical tokens regardless
                of order and ignores near misses (typos are the Jaro-Winkler signal's job).
  trigram       cosine similarity of character trigram count vectors over the whole name, padded
                with two leading spaces and one trailing space as PostgreSQL pg_trgm does.
Floating point operations are ordered explicitly (no sum(), no fsum) so both languages produce
bit-identical doubles.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache

from claimscope.aml.normalise import shared, tokens_of

MAX_WINKLER_PREFIX = 4


@dataclass(frozen=True, slots=True, eq=False)
class PreparedName:
    normalised: str
    tokens: tuple[str, ...]
    trigrams: dict[str, int]
    trigram_norm2: int


@dataclass(frozen=True, slots=True)
class PairScore:
    jaro_winkler: float
    coverage: float
    trigram: float


def trigram_counts(text: str) -> dict[str, int]:
    padded = f"  {text} "
    counts: dict[str, int] = {}
    for start in range(len(padded) - 2):
        gram = padded[start : start + 3]
        counts[gram] = counts.get(gram, 0) + 1
    return counts


def prepare(normalised: str) -> PreparedName:
    counts = trigram_counts(normalised)
    norm2 = 0
    for count in counts.values():
        norm2 += count * count
    return PreparedName(normalised, tokens_of(normalised), counts, norm2)


def _match_flags(a: str, b: str) -> tuple[list[bool], list[bool], int]:
    """Jaro matching: characters within the window, each character of b used once."""
    window = max(0, max(len(a), len(b)) // 2 - 1)
    flags_a = [False] * len(a)
    flags_b = [False] * len(b)
    matches = 0
    for i, char in enumerate(a):
        for j in range(max(0, i - window), min(len(b), i + window + 1)):
            if not flags_b[j] and char == b[j]:
                flags_a[i] = flags_b[j] = True
                matches += 1
                break
    return flags_a, flags_b, matches


def _half_transpositions(a: str, b: str, flags_a: list[bool], flags_b: list[bool]) -> int:
    """Matched characters that appear in a different order, halved and floored."""
    swaps = 0
    k = 0
    for i, char in enumerate(a):
        if flags_a[i]:
            while not flags_b[k]:
                k += 1
            if char != b[k]:
                swaps += 1
            k += 1
    return swaps // 2


@lru_cache(maxsize=2_000_000)
def jaro_winkler(a: str, b: str) -> float:
    """Jaro-Winkler similarity in [0, 1]; halved transposition count, boost above 0.7."""
    len_a, len_b = len(a), len(b)
    if len_a == 0 and len_b == 0:
        return 1.0
    if len_a == 0 or len_b == 0:
        return 0.0
    flags_a, flags_b, matches = _match_flags(a, b)
    if matches == 0:
        return 0.0
    transpositions = _half_transpositions(a, b, flags_a, flags_b)
    jaro = (matches / len_a + matches / len_b + (matches - transpositions) / matches) / 3.0
    config = shared()
    if jaro > config.jw_boost_threshold:
        prefix = 0
        for i in range(min(MAX_WINKLER_PREFIX, len_a, len_b)):
            if a[i] != b[i]:
                break
            prefix += 1
        jaro = jaro + prefix * config.jw_prefix_scale * (1.0 - jaro)
    return jaro


def token_similarity(a: str, b: str) -> float:
    """Jaro-Winkler, with an initial standing for any token that starts with that letter."""
    if a == b:
        return 1.0
    similarity = jaro_winkler(a, b)
    if (len(a) == 1 or len(b) == 1) and a[0] == b[0]:
        return max(similarity, shared().initial_similarity)
    return similarity


def aligned_similarities(query: tuple[str, ...], candidate: tuple[str, ...]) -> list[float]:
    """Greedy one-to-one token pairing, best pair first, ties broken by position."""
    pairs = [
        (token_similarity(q, c), i, j) for i, q in enumerate(query) for j, c in enumerate(candidate)
    ]
    pairs.sort(key=lambda pair: (-pair[0], pair[1], pair[2]))
    used_query: set[int] = set()
    used_candidate: set[int] = set()
    chosen: list[float] = []
    for similarity, i, j in pairs:
        if i in used_query or j in used_candidate:
            continue
        used_query.add(i)
        used_candidate.add(j)
        chosen.append(similarity)
    return chosen


def token_jaro_winkler(query: tuple[str, ...], candidate: tuple[str, ...]) -> float:
    if not query or not candidate:
        return 0.0
    total = 0.0
    for similarity in aligned_similarities(query, candidate):
        total += similarity
    return total / max(len(query), len(candidate))


def token_coverage(query: tuple[str, ...], candidate: tuple[str, ...]) -> float:
    query_set, candidate_set = set(query), set(candidate)
    if not query_set or not candidate_set:
        return 0.0
    return 2 * len(query_set & candidate_set) / (len(query_set) + len(candidate_set))


def trigram_cosine(query: PreparedName, candidate: PreparedName) -> float:
    if query.trigram_norm2 == 0 or candidate.trigram_norm2 == 0:
        return 0.0
    small, large = (
        (query.trigrams, candidate.trigrams)
        if len(query.trigrams) <= len(candidate.trigrams)
        else (candidate.trigrams, query.trigrams)
    )
    dot = 0
    for gram, count in small.items():
        dot += count * large.get(gram, 0)
    return dot / (math.sqrt(query.trigram_norm2) * math.sqrt(candidate.trigram_norm2))


def score_pair(query: PreparedName, candidate: PreparedName) -> PairScore:
    return PairScore(
        jaro_winkler=token_jaro_winkler(query.tokens, candidate.tokens),
        coverage=token_coverage(query.tokens, candidate.tokens),
        trigram=trigram_cosine(query, candidate),
    )
