"""Choose matcher weights, adjustments and thresholds on the tuning half of the benchmark.

The raw similarity components of every candidate are computed once, so a configuration can be
scored with a few array operations instead of a full re-screen. The arithmetic order matches
Matcher.finish, and the final metrics are always recomputed with the real matcher.

Procedure (coordinate search, chosen so each stage has one clear objective):
  1. Weights: maximise F1 of name-only matching (identifiers ignored) over the weight grid.
  2. Adjustments and weak-alias factor: maximise F1 plus a quarter of the hit-tier recall,
     where the hit threshold is the lowest one that lets at most 1 percent of hard negatives
     reach "hit". The review threshold is the F1-optimal one below that.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from itertools import product

import numpy as np
import numpy.typing as npt

from claimscope.aml.cases import QueryCase
from claimscope.aml.config import MatcherConfig
from claimscope.aml.match import Matcher, Scored, country_state, dob_state

Floats = npt.NDArray[np.float64]
Bools = npt.NDArray[np.bool_]
THRESHOLDS: Floats = np.arange(0.5, 1.0, 0.0025) + 0.00125
HARD_HIT_TARGET = 0.01
HIT_RECALL_WEIGHT = 0.25
WEIGHT_STEPS = 10


@dataclass(frozen=True)
class CaseArrays:
    """Padded candidate components for a list of cases (Q cases, K candidates each)."""

    components: Floats
    weak: Bools
    dob: npt.NDArray[np.int64]
    country: npt.NDArray[np.int64]
    valid: Bools
    source: Bools
    positive: Bools
    random_negative: Bools
    hard_negative: Bools


def _state_code(state: bool | None) -> int:
    return 0 if state is None else (1 if state else 2)


def build_arrays(
    matcher: Matcher, cases: list[QueryCase], scored_lists: list[list[Scored]]
) -> CaseArrays:
    width = max((len(s) for s in scored_lists), default=1) or 1
    shape = (len(cases), width)
    components = np.zeros((*shape, 3), dtype=np.float64)
    weak = np.zeros(shape, dtype=np.bool_)
    dob = np.zeros(shape, dtype=np.int64)
    country = np.zeros(shape, dtype=np.int64)
    valid = np.zeros(shape, dtype=np.bool_)
    source = np.zeros(shape, dtype=np.bool_)
    for row, (case, scored) in enumerate(zip(cases, scored_lists, strict=True)):
        for col, item in enumerate(scored):
            record = matcher.records[item.record_id]
            entry = matcher.entries[record.entry_index]
            components[row, col] = (item.jaro_winkler, item.coverage, item.trigram)
            weak[row, col] = record.kind == "weak_alias"
            dob[row, col] = _state_code(dob_state(entry, case.request))
            country[row, col] = _state_code(country_state(entry, case.request))
            valid[row, col] = True
            source[row, col] = record.entry_index == case.source_entry
    kinds = np.array([c.kind for c in cases])
    return CaseArrays(
        components=components,
        weak=weak,
        dob=dob,
        country=country,
        valid=valid,
        source=source,
        positive=kinds == "positive",
        random_negative=kinds == "random_negative",
        hard_negative=kinds == "hard_negative",
    )


def _scores(a: CaseArrays, config: MatcherConfig) -> Floats:
    c = a.components
    blended = np.minimum(
        1.0,
        config.weight_jaro_winkler * c[..., 0]
        + config.weight_coverage * c[..., 1]
        + config.weight_trigram * c[..., 2],
    )
    names = np.where(a.weak, blended * config.weak_alias_factor, blended)
    dob_adjust = np.array([0.0, config.dob_agree, -config.dob_disagree])
    country_adjust = np.array([0.0, config.country_agree, -config.country_disagree])
    adjusted: Floats = names + dob_adjust[a.dob] + country_adjust[a.country]
    return np.clip(adjusted, 0.0, 1.0)


def _top_and_source(a: CaseArrays, config: MatcherConfig) -> tuple[Floats, Floats]:
    scores = _scores(a, config)
    top = np.where(a.valid, scores, 0.0).max(axis=1)
    source = np.where(a.valid & a.source, scores, -1.0).max(axis=1)
    return top, source


def _f1_curve(true_pos: Floats, positives: int, false_pos: Floats) -> Floats:
    denominator = 2 * true_pos + false_pos + (positives - true_pos)
    return np.divide(2 * true_pos, denominator, out=np.zeros_like(true_pos), where=denominator > 0)


def best_name_only_f1(positive: Floats, negative: Floats) -> float:
    true_pos = (positive[:, None] >= THRESHOLDS[None, :]).sum(axis=0).astype(float)
    false_pos = (negative[:, None] >= THRESHOLDS[None, :]).sum(axis=0).astype(float)
    return float(_f1_curve(true_pos, len(positive), false_pos).max())


def tune_weights(a: CaseArrays, base: MatcherConfig) -> tuple[MatcherConfig, float]:
    """Stage 1: best weights when identifiers are ignored."""
    neutral = replace(
        base, dob_agree=0.0, dob_disagree=0.0, country_agree=0.0, country_disagree=0.0
    )
    best, best_f1 = base, -1.0
    for jw, cov in product(range(1, WEIGHT_STEPS), range(WEIGHT_STEPS)):
        tri = WEIGHT_STEPS - jw - cov
        if tri < 0:
            continue
        trial = replace(
            neutral,
            weight_jaro_winkler=jw / WEIGHT_STEPS,
            weight_coverage=cov / WEIGHT_STEPS,
            weight_trigram=tri / WEIGHT_STEPS,
        )
        top, source = _top_and_source(a, trial)
        score = best_name_only_f1(source[a.positive], top[a.random_negative])
        if score > best_f1:
            best, best_f1 = trial, score
    return replace(
        base,
        weight_jaro_winkler=best.weight_jaro_winkler,
        weight_coverage=best.weight_coverage,
        weight_trigram=best.weight_trigram,
    ), best_f1


@dataclass(frozen=True)
class Operating:
    config: MatcherConfig
    f1: float
    hit_recall: float
    objective: float


def choose_thresholds(
    positive: Floats, random_top: Floats, hard_top: Floats
) -> tuple[float, float, float, float]:
    """(review, hit, f1, hit_recall) for one score set; hard negatives count only at hit."""
    hard_rate = (hard_top[:, None] >= THRESHOLDS[None, :]).mean(axis=0)
    allowed = np.nonzero(hard_rate <= HARD_HIT_TARGET)[0]
    hit_index = int(allowed[0]) if len(allowed) else len(THRESHOLDS) - 1
    hard_false_pos = float((hard_top >= THRESHOLDS[hit_index]).sum())
    true_pos = (positive[:, None] >= THRESHOLDS[None, :]).sum(axis=0).astype(float)
    false_pos = (random_top[:, None] >= THRESHOLDS[None, :]).sum(axis=0) + hard_false_pos
    f1 = _f1_curve(true_pos, len(positive), false_pos.astype(float))[: hit_index + 1]
    review_index = int(len(f1) - 1 - np.argmax(f1[::-1]))
    hit_recall = float((positive >= THRESHOLDS[hit_index]).mean())
    return (
        float(THRESHOLDS[review_index]),
        float(THRESHOLDS[hit_index]),
        float(f1[review_index]),
        hit_recall,
    )


def tune_adjustments(a: CaseArrays, base: MatcherConfig) -> list[Operating]:
    """Stage 2: every adjustment combination, best objective first."""
    results: list[Operating] = []
    grid = product(
        (0.0, 0.05, 0.10),
        (0.15, 0.25, 0.35),
        (0.0, 0.03, 0.06),
        (0.05, 0.10, 0.15),
        (0.85, 0.92, 1.0),
    )
    for dob_up, dob_down, country_up, country_down, weak in grid:
        trial = replace(
            base,
            dob_agree=dob_up,
            dob_disagree=dob_down,
            country_agree=country_up,
            country_disagree=country_down,
            weak_alias_factor=weak,
        )
        top, source = _top_and_source(a, trial)
        review, hit, f1, hit_recall = choose_thresholds(
            source[a.positive], top[a.random_negative], top[a.hard_negative]
        )
        objective = f1 + HIT_RECALL_WEIGHT * hit_recall
        results.append(Operating(trial.with_thresholds(review, hit), f1, hit_recall, objective))
    return sorted(results, key=lambda r: -r.objective)
