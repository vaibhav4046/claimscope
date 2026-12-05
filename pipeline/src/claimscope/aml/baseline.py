"""rapidfuzz baseline: plain fuzzy name matching with one threshold and no identifiers.

Every name variant of every entry is scored against each query with each of four rapidfuzz
scorers. The scorer and its threshold are chosen by F1 on the tuning half, exactly as the matcher
is tuned, and the chosen pair is then evaluated once on the test half. An entry's score is its
best name. The baseline sees the same normalised query name as the real matcher and nothing else,
no birth year, country or entity type, and it scores every listed name instead of a candidate
shortlist, so it is never penalised for a candidate miss.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
from rapidfuzz import fuzz, process

from claimscope.aml.cases import QueryCase
from claimscope.aml.evaluate import Tally, evaluate_scores
from claimscope.aml.normalise import normalise_name
from claimscope.aml.types import Entry

CHUNK = 200
SCORERS = {
    "ratio": fuzz.ratio,
    "token_sort_ratio": fuzz.token_sort_ratio,
    "token_set_ratio": fuzz.token_set_ratio,
    "WRatio": fuzz.WRatio,
}
Floats = npt.NDArray[np.float64]


@dataclass(frozen=True)
class BaselineResult:
    """The chosen scorer with its test-half tally, plus every scorer's tuning-half outcome."""

    scorer: str
    threshold: float
    tally: Tally
    tuning: dict[str, tuple[float, float]]  # scorer -> (best threshold, tuning-half F1)


def entry_scores(
    entries: list[Entry], cases: list[QueryCase], scorer_name: str
) -> tuple[Floats, Floats]:
    """(top entry score, source entry score) per case on a 0 to 100 scale."""
    names = [n.normalised for e in entries for n in e.names]
    starts = np.cumsum([0] + [len(e.names) for e in entries[:-1]])
    queries = [normalise_name(c.request.name) for c in cases]
    top = np.zeros(len(cases))
    source = np.full(len(cases), -1.0)
    for begin in range(0, len(cases), CHUNK):
        batch = queries[begin : begin + CHUNK]
        matrix = process.cdist(
            batch, names, scorer=SCORERS[scorer_name], dtype=np.uint8, workers=-1
        )
        per_entry = np.maximum.reduceat(matrix, starts, axis=1)
        top[begin : begin + len(batch)] = per_entry.max(axis=1)
        for offset in range(len(batch)):
            target = cases[begin + offset].source_entry
            if target is not None:
                source[begin + offset] = per_entry[offset, target]
    return top, source


def best_threshold(cases: list[QueryCase], top: Floats, source: Floats) -> tuple[float, float]:
    """(threshold, F1) with the highest F1 on these cases over 50 to 100."""
    best = (50.0, -1.0)
    for threshold in range(50, 101):
        f1 = evaluate_scores(cases, top, source, float(threshold)).f1()
        if f1 > best[1]:
            best = (float(threshold), f1)
    return best


def run_baseline(
    entries: list[Entry], tune: list[QueryCase], test: list[QueryCase]
) -> BaselineResult:
    """Pick scorer and threshold on the tuning half by F1, report once on the test half."""
    tuning = {name: best_threshold(tune, *entry_scores(entries, tune, name)) for name in SCORERS}
    scorer = max(tuning, key=lambda name: tuning[name][1])
    threshold = tuning[scorer][0]
    top, source = entry_scores(entries, test, scorer)
    return BaselineResult(scorer, threshold, evaluate_scores(test, top, source, threshold), tuning)
