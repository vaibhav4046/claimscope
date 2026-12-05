"""Near-duplicate narratives by word shingles and MinHash, deterministic end to end.

Each narrative becomes a set of overlapping 4-word shingles. A MinHash signature of 64 values
estimates the Jaccard similarity of two sets as the share of signature positions that agree
(standard error about 0.06 at a similarity of 0.5). Word hashes come from BLAKE2b rather than
Python's salted hash(), and the permutation constants from a seeded generator, so the same
corpus always gives the same signatures.

Comparing every narrative with every earlier one is quadratic, so each claim is compared only
with claims whose loss date lies within a few days of its own. A staged-collision ring retells
one event, so its members share a loss date or sit within two days of it. The limit is a
documented ceiling: a duplicate story told weeks apart is not found.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.constants import SEED

UIntArray = NDArray[np.uint64]
SignatureArray = NDArray[np.uint32]
IntArray = NDArray[np.int64]
FloatArray = NDArray[np.float64]

SHINGLE_WORDS = 4
SIGNATURE_SIZE = 64
CHUNK_DOCS = 20_000
DEFAULT_DAY_WINDOW = 3
DEFAULT_FLOOR = 0.5
HEAD_POSITIONS = 12
HEAD_MATCHES = 2
_TOKEN = r"[a-z0-9]+"


def word_hash(word: str) -> int:
    return int.from_bytes(hashlib.blake2b(word.encode("utf-8"), digest_size=8).digest(), "little")


def _constants(seed: int) -> tuple[UIntArray, UIntArray, UIntArray]:
    rng = np.random.default_rng(seed)
    high = np.iinfo(np.uint64).max
    odd = rng.integers(1, high, size=SIGNATURE_SIZE + SHINGLE_WORDS, dtype=np.uint64) | np.uint64(1)
    xor = rng.integers(1, high, size=SIGNATURE_SIZE, dtype=np.uint64)
    return odd[:SIGNATURE_SIZE], xor, odd[SIGNATURE_SIZE:]


def _tokens(texts: Sequence[str]) -> tuple[UIntArray, IntArray]:
    """Flat word hashes and the index of the document each word came from."""
    frame = pl.DataFrame({"doc": np.arange(len(texts), dtype=np.int64), "text": list(texts)})
    words = (
        frame.select("doc", pl.col("text").str.to_lowercase().str.extract_all(_TOKEN).alias("word"))
        .explode("word")
        .drop_nulls()
    )
    distinct = words["word"].unique().to_list()
    hashed = words["word"].replace_strict(
        distinct, [word_hash(w) for w in distinct], return_dtype=pl.UInt64
    )
    return hashed.to_numpy(), words["doc"].to_numpy()


def _shingles(hashes: UIntArray, docs: IntArray, mult: UIntArray) -> tuple[UIntArray, IntArray]:
    """Shingle hashes per document. A document shorter than one shingle falls back to its
    single words so that short texts still compare."""
    count = len(hashes) - SHINGLE_WORDS + 1
    covered = np.zeros(0, dtype=np.int64)
    shingle = np.zeros(0, dtype=np.uint64)
    shingle_doc = np.zeros(0, dtype=np.int64)
    if count > 0:
        shingle = np.zeros(count, dtype=np.uint64)
        for offset in range(SHINGLE_WORDS):
            shingle += hashes[offset : offset + count] * mult[offset]
        inside = docs[:count] == docs[SHINGLE_WORDS - 1 : SHINGLE_WORDS - 1 + count]
        shingle, shingle_doc = shingle[inside], docs[:count][inside]
        covered = np.unique(shingle_doc)
    short = ~np.isin(docs, covered)
    shingle = np.concatenate([shingle, hashes[short] * mult[0]])
    shingle_doc = np.concatenate([shingle_doc, docs[short]])
    order = np.argsort(shingle_doc, kind="stable")
    return shingle[order], shingle_doc[order]


def _signatures_for(texts: Sequence[str], seed: int, offset: int) -> SignatureArray:
    odd, xor, mult = _constants(seed)
    hashes, docs = _tokens(texts)
    shingle, owner = _shingles(hashes, docs, mult)
    signature = (
        (np.arange(len(texts), dtype=np.uint64)[:, None] + np.uint64(offset)) * np.uint64(64)
        + np.arange(SIGNATURE_SIZE, dtype=np.uint64)[None, :]
    ).astype(np.uint32)
    if len(shingle) == 0:
        return signature
    starts = np.flatnonzero(np.r_[True, owner[1:] != owner[:-1]])
    present = owner[starts]
    for position in range(SIGNATURE_SIZE):
        mixed = (shingle ^ xor[position]) * odd[position]
        signature[present, position] = (np.minimum.reduceat(mixed, starts) >> np.uint64(32)).astype(
            np.uint32
        )
    return signature


def minhash_signatures(texts: Sequence[str], seed: int = SEED) -> SignatureArray:
    """One row of 64 MinHash values per text. An empty text gets values no other text shares."""
    parts = [
        _signatures_for(texts[start : start + CHUNK_DOCS], seed, start)
        for start in range(0, len(texts), CHUNK_DOCS)
    ]
    if not parts:
        return np.zeros((0, SIGNATURE_SIZE), dtype=np.uint32)
    return np.concatenate(parts)


def _matching_pairs(
    signatures: SignatureArray,
    left: IntArray,
    right: IntArray,
    floor: float,
    *,
    same_group: bool,
) -> tuple[IntArray, IntArray, FloatArray]:
    """Pairs between two row sets whose estimated similarity reaches `floor`. A cheap prefilter
    on the first signature positions drops almost every unrelated pair before the full compare:
    at a true similarity of 0.5 it keeps 99.7 percent of pairs, at 0.05 about 12 percent."""
    head = np.zeros((len(left), len(right)), dtype=np.uint8)
    for position in range(HEAD_POSITIONS):
        head += signatures[left, position][:, None] == signatures[right, position][None, :]
    keep = head >= HEAD_MATCHES
    if same_group:
        keep &= np.triu(np.ones(keep.shape, dtype=bool), k=1)
    rows, cols = np.nonzero(keep)
    first, second = left[rows], right[cols]
    similarity = (signatures[first] == signatures[second]).mean(axis=1)
    reached = similarity >= floor
    return first[reached], second[reached], similarity[reached]


def similar_pairs(
    signatures: SignatureArray,
    loss_days: IntArray,
    day_window: int = DEFAULT_DAY_WINDOW,
    floor: float = DEFAULT_FLOOR,
) -> tuple[IntArray, IntArray, FloatArray]:
    """Pairs of rows whose estimated similarity reaches `floor`, among claims whose loss dates
    are at most `day_window` days apart. Returned as (lower row, higher row, similarity)."""
    order = np.argsort(loss_days, kind="stable")
    days = loss_days[order]
    found: list[tuple[IntArray, IntArray, FloatArray]] = []
    for day in np.unique(days):
        start, stop = np.searchsorted(days, day, "left"), np.searchsorted(days, day, "right")
        group = order[start:stop]
        ahead = order[stop : np.searchsorted(days, day + day_window, "right")]
        found.append(_matching_pairs(signatures, group, group, floor, same_group=True))
        if len(ahead):
            found.append(_matching_pairs(signatures, group, ahead, floor, same_group=False))
    if not found:
        return np.empty(0, np.int64), np.empty(0, np.int64), np.empty(0, np.float64)
    first = np.concatenate([item[0] for item in found])
    second = np.concatenate([item[1] for item in found])
    similarity = np.concatenate([item[2] for item in found])
    return np.minimum(first, second), np.maximum(first, second), similarity
