"""Assemble metrics_aml.json and the fuller benchmark report from the tallies of one run.

metrics_aml.json is the AmlMetrics contract (web/lib/contracts/metrics.ts). Every number in it,
the headline, the strict and name-only lines and the hard-negative rates, is computed here from
the same Tally objects, so the lines can be compared without guessing what each one means. The
report adds the tuning detail, the hit-tier recall, the baseline's per-scorer tuning and the
recall that remains once normalisation-covered positives are set aside.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from claimscope.aml.baseline import BaselineResult
from claimscope.aml.config import MatcherConfig, config_to_json
from claimscope.aml.evaluate import LabelCount, Tally, uncovered_recall
from claimscope.aml.index_io import SanctionsData
from claimscope.aml.latency import Latency
from claimscope.aml.perturb import PERTURBATIONS
from claimscope.aml.tuning import Operating
from claimscope.manifest import utc_now_iso

COVERED_DEFINITION = (
    "A positive is normalisation-covered when its query equals a name the list holds for the "
    "source entry once both are normalised, ignoring word order. Such a query needs no fuzzy "
    "matching."
)
NOTES: tuple[str, ...] = (
    "Headline precision, recall and F1 give the matcher the full input (name plus birth year, "
    "country and entity type when supplied). Hard negatives count as false positives only at "
    "the hit tier, because review is their designed outcome.",
    "strictHardNegativesAtReview is the same test set with hard negatives also false at review. "
    "hardNegativeHitRate is the share of hard negatives at hit, hardNegativeAlertRate the share "
    "at review or hit; both are measured on the same hard negatives.",
    "nameOnlyMatcher and baseline see the query name alone: no birth year, country or entity "
    "type. Hard negatives are false positives whenever flagged. Compare nameOnlyMatcher with "
    "baseline, never the headline with baseline.",
    "nameOnlyMatcher keeps the thresholds tuned with identifiers and is not retuned. The "
    "baseline picks scorer and threshold by F1 on the tuning half among ratio, token_sort_ratio, "
    "token_set_ratio and WRatio, then is evaluated once on the test half.",
    "The baseline scores every listed name while the matcher scores a candidate shortlist, and "
    "it counts a positive as found when the source entry reaches the threshold even if it ranks "
    "below ten. Both choices favour the baseline.",
    "hitRecall is the share of positives found at the hit tier. The other detected positives sit "
    "at review. Tuning sets the hit threshold at the lowest value that lets at most 1 percent of "
    "tuning-half hard negatives reach hit.",
    "nameOnlyTuningF1 is the weight-search objective on the tuning half: random negatives only, "
    "no hard negatives. It is not comparable with the test-half numbers.",
    "normalisationCovered lists how many positives of each perturbation type need no fuzzy "
    "matching. case_punctuation and alias are covered by construction, token_swap by the "
    "order-insensitive alignment. The normaliser's table maps non-Latin characters, so a Latin "
    "respelling such as mohammed to muhammad is covered only when the list holds that spelling.",
)


@dataclass(frozen=True)
class Outcomes:
    """Tallies of one benchmark run."""

    tune: Tally  # tuned matcher on the tuning half, in-sample for the thresholds
    test: Tally  # tuned matcher on the test half, the headline
    name_only: Tally  # same matcher and thresholds, query name alone, test half
    baseline: BaselineResult


def _rate(count: int, total: int) -> float:
    return round(count / max(1, total), 4)


def _optional(value: float | None) -> float | None:
    return None if value is None else round(value, 4)


def prf(tally: Tally, strict: bool = False) -> dict[str, float]:
    return {
        "precision": round(tally.precision(strict), 4),
        "recall": round(tally.recall(), 4),
        "f1": round(tally.f1(strict), 4),
    }


def tally_summary(tally: Tally, strict: bool = False) -> dict[str, Any]:
    uncovered, uncovered_recall_value = uncovered_recall(tally.by_label.values())
    return {
        **prf(tally, strict),
        "positives": tally.positives,
        "randomNegatives": tally.random_negatives,
        "hardNegatives": tally.hard_negatives,
        "hardNegativeHitRate": _rate(tally.hard_hit, tally.hard_negatives),
        "hardNegativeAlertRate": _rate(tally.hard_flagged, tally.hard_negatives),
        "positivesExcludingCovered": uncovered,
        "recallExcludingCovered": _optional(uncovered_recall_value),
    }


def build_metrics(
    data: SanctionsData, config: MatcherConfig, outcomes: Outcomes, latency: Latency
) -> dict[str, Any]:
    test = outcomes.test
    recall_by_type = {label: (n, recall) for label, n, recall in test.per_label_recall()}
    return {
        "generatedAt": utc_now_iso(),
        "entries": len(data.entries),
        "names": sum(len(e.names) for e in data.entries),
        "thresholds": {"review": config.review, "hit": config.hit},
        "benchmark": {
            "positives": test.positives,
            "negatives": test.random_negatives + test.hard_negatives,
            **prf(test),
            "byPerturbation": [
                {
                    "type": label,
                    "n": recall_by_type[label][0],
                    "recall": round(recall_by_type[label][1], 4),
                }
                for label in PERTURBATIONS
                if label in recall_by_type
            ],
            "baselineRapidfuzz": prf(outcomes.baseline.tally),
            "hardNegatives": {
                "n": test.hard_negatives,
                "falsePositiveRate": _rate(test.hard_hit, test.hard_negatives),
                "alertRateAtReview": _rate(test.hard_flagged, test.hard_negatives),
            },
            "strict": prf(test, strict=True),
            "nameOnly": prf(outcomes.name_only, strict=True),
        },
        "latencyMs": {"p50": round(latency.p50, 3), "p95": round(latency.p95, 3)},
    }


def _covered_row(label: str, count: LabelCount) -> dict[str, Any]:
    _remaining, remaining_recall = uncovered_recall([count])
    return {
        "type": label,
        "n": count.n,
        "covered": count.covered,
        "recall": round(count.detected / count.n, 4),
        "recallExcludingCovered": _optional(remaining_recall),
    }


def coverage_section(test: Tally) -> dict[str, Any]:
    remaining, remaining_recall = uncovered_recall(test.by_label.values())
    return {
        "definition": COVERED_DEFINITION,
        "covered": sum(count.covered for count in test.by_label.values()),
        "positivesExcludingCovered": remaining,
        "recallExcludingCovered": _optional(remaining_recall),
        "byPerturbation": [
            _covered_row(label, test.by_label[label])
            for label in PERTURBATIONS
            if label in test.by_label
        ],
    }


def build_report(
    chosen: Operating,
    leaders: list[Operating],
    *,
    seed: int,
    weight_search_f1: float,
    outcomes: Outcomes,
    latency: Latency,
) -> dict[str, Any]:
    baseline = outcomes.baseline
    return {
        "seed": seed,
        "chosenMatcher": config_to_json(chosen.config),
        "tuningObjective": {
            "f1": chosen.f1,
            "hitRecall": chosen.hit_recall,
            "total": chosen.objective,
        },
        "nameOnlyTuningF1": weight_search_f1,
        "runnersUp": [
            config_to_json(op.config) | {"objective": op.objective} for op in leaders[1:4]
        ],
        "tuneHalf": tally_summary(outcomes.tune)
        | {"hitRecall": round(outcomes.tune.hit_recall(), 4)},
        "testHalf": tally_summary(outcomes.test)
        | {"hitRecall": round(outcomes.test.hit_recall(), 4)},
        "strictHardNegativesAtReview": tally_summary(outcomes.test, strict=True),
        "nameOnlyMatcher": tally_summary(outcomes.name_only, strict=True),
        "baseline": {
            "scorer": baseline.scorer,
            "threshold": baseline.threshold,
            **tally_summary(baseline.tally, strict=True),
        },
        "baselineTuning": [
            {"scorer": name, "threshold": threshold, "tuneF1": round(f1, 4)}
            for name, (threshold, f1) in baseline.tuning.items()
        ],
        "normalisationCovered": coverage_section(outcomes.test),
        "latency": {
            "queries": latency.queries,
            "p50": latency.p50,
            "p95": latency.p95,
            "indexLoadMs": latency.load_ms,
            "coldStartMs": latency.cold_start_ms,
        },
        "notes": list(NOTES),
    }
