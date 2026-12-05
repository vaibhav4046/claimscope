"""Benchmark scoring: precision, recall, F1, per-perturbation recall and hard-negative rates.

Definitions (also written into the report so nobody has to guess):
  positive      a perturbed real name. Detected when the decision is not "clear" and the source
                entry is among the returned matches. Detected at "hit" when the decision is "hit".
  random        a synthetic name. A false positive when the decision is not "clear".
  hard negative a very common name with a disagreeing identifier. A false positive only when the
                decision is "hit", because "review" is the designed outcome for a name collision.
                In strict mode a hard negative is also a false positive at "review".
  covered       a positive whose query already equals a listed name once normalised (see
                cases.is_normalisation_covered). It tests the normaliser, not fuzzy matching, so
                recall is also reported without these positives.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field

import numpy as np
import numpy.typing as npt

from claimscope.aml.cases import QueryCase
from claimscope.aml.match import Matcher, Scored, ScreenRequest

Item = tuple[QueryCase, list[Scored]]


@dataclass
class LabelCount:
    """Positives of one perturbation type: all, detected, and the normalisation-covered subset."""

    n: int = 0
    detected: int = 0
    covered: int = 0
    covered_detected: int = 0


def uncovered_recall(counts: Iterable[LabelCount]) -> tuple[int, float | None]:
    """(positives not covered by normalisation, recall on them); None when there are none."""
    total = found = 0
    for count in counts:
        total += count.n - count.covered
        found += count.detected - count.covered_detected
    return total, (found / total if total else None)


@dataclass
class Tally:
    positives: int = 0
    detected: int = 0
    hit_detected: int = 0
    random_negatives: int = 0
    random_false: int = 0
    hard_negatives: int = 0
    hard_hit: int = 0
    hard_flagged: int = 0
    by_label: dict[str, LabelCount] = field(default_factory=lambda: defaultdict(LabelCount))

    def add_positive(
        self, label: str, detected: bool, *, covered: bool = False, hit: bool = False
    ) -> None:
        self.positives += 1
        self.detected += detected
        self.hit_detected += hit
        count = self.by_label[label]
        count.n += 1
        count.detected += detected
        count.covered += covered
        count.covered_detected += covered and detected

    def add_random(self, flagged: bool) -> None:
        self.random_negatives += 1
        self.random_false += flagged

    def add_hard(self, hit: bool, flagged: bool) -> None:
        self.hard_negatives += 1
        self.hard_hit += hit
        self.hard_flagged += flagged

    def false_positives(self, strict: bool) -> int:
        return self.random_false + (self.hard_flagged if strict else self.hard_hit)

    def precision(self, strict: bool = False) -> float:
        flagged = self.detected + self.false_positives(strict)
        return self.detected / flagged if flagged else 0.0

    def recall(self) -> float:
        return self.detected / self.positives if self.positives else 0.0

    def hit_recall(self) -> float:
        return self.hit_detected / self.positives if self.positives else 0.0

    def f1(self, strict: bool = False) -> float:
        p, r = self.precision(strict), self.recall()
        return 2 * p * r / (p + r) if p + r else 0.0

    def per_label_recall(self) -> list[tuple[str, int, float]]:
        return [(label, c.n, c.detected / c.n) for label, c in sorted(self.by_label.items())]


def name_only_request(request: ScreenRequest) -> ScreenRequest:
    """The query name alone, which is all the rapidfuzz baseline is given."""
    return ScreenRequest(request.name)


def name_only_items(matcher: Matcher, items: list[Item]) -> list[Item]:
    """Candidates for the name alone. The entity-type filter narrows candidates, so it goes too."""
    return [
        (
            case,
            scored
            if case.request.type is None
            else matcher.components(name_only_request(case.request)),
        )
        for case, scored in items
    ]


def evaluate_matcher(matcher: Matcher, items: list[Item], *, name_only: bool = False) -> Tally:
    """Run the finishing stages of the real matcher over pre-computed candidate scores."""
    if name_only:
        items = name_only_items(matcher, items)
    tally = Tally()
    for case, scored in items:
        request = name_only_request(case.request) if name_only else case.request
        result = matcher.finish(scored, request)
        if case.kind == "positive":
            source_id = matcher.entries[case.source_entry or 0].id
            found = result.decision != "clear" and any(
                m.entry_id == source_id for m in result.matches
            )
            tally.add_positive(
                case.label,
                found,
                covered=case.covered,
                hit=found and result.decision == "hit",
            )
        elif case.kind == "random_negative":
            tally.add_random(result.decision != "clear")
        else:
            tally.add_hard(result.decision == "hit", result.decision != "clear")
    return tally


def evaluate_scores(
    cases: list[QueryCase],
    top: npt.NDArray[np.float64],
    source: npt.NDArray[np.float64],
    threshold: float,
) -> Tally:
    """Single-tier scoring for a baseline: flagged means score at or above the threshold."""
    tally = Tally()
    for index, case in enumerate(cases):
        if case.kind == "positive":
            tally.add_positive(case.label, bool(source[index] >= threshold), covered=case.covered)
        elif case.kind == "random_negative":
            tally.add_random(bool(top[index] >= threshold))
        else:
            flagged = bool(top[index] >= threshold)
            tally.add_hard(flagged, flagged)
    return tally
