"""Benchmark the matcher, tune it on one half and report on the other, write metrics_aml.json.

Flow: build queries (cases.py), compute candidate components once, tune weights, adjustments
and thresholds on the tuning half (tuning.py), store them in the index, evaluate the test half
with the real matcher, compare with a rapidfuzz baseline that is given the query name alone,
and time the TypeScript runtime. bench_report.py turns the tallies into metrics_aml.json and a
fuller report with ablations in data/interim/aml_bench_report.json.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from claimscope.aml.baseline import run_baseline
from claimscope.aml.bench_report import Outcomes, build_metrics, build_report
from claimscope.aml.cases import build_cases
from claimscope.aml.evaluate import Item, evaluate_matcher
from claimscope.aml.index_io import SanctionsData, read_index, write_index
from claimscope.aml.latency import measure_latency
from claimscope.aml.match import Matcher
from claimscope.aml.tuning import build_arrays, tune_adjustments, tune_weights
from claimscope.paths import INTERIM_DIR, WEB_DATA_DIR

SEED = 20260101
METRICS_PATH = WEB_DATA_DIR / "metrics_aml.json"
REPORT_PATH = INTERIM_DIR / "aml_bench_report.json"


@dataclass(frozen=True)
class BenchResult:
    metrics: dict[str, Any]
    report: dict[str, Any]


def _write_json(path: Path, document: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def run_bench() -> BenchResult:
    data = read_index()
    matcher = Matcher(data.entries, data.config)
    cases = build_cases(data.entries, SEED)
    items: list[Item] = [(case, matcher.components(case.request)) for case in cases]
    tune_items = [item for item in items if item[0].half == "tune"]
    test_items = [item for item in items if item[0].half == "test"]
    tune_cases = [case for case, _ in tune_items]
    test_cases = [case for case, _ in test_items]

    arrays = build_arrays(matcher, tune_cases, [scored for _, scored in tune_items])
    weighted, weight_search_f1 = tune_weights(arrays, data.config)
    leaders = tune_adjustments(arrays, weighted)
    chosen = leaders[0]
    tuned = matcher.with_config(chosen.config)
    outcomes = Outcomes(
        tune=evaluate_matcher(tuned, tune_items),
        test=evaluate_matcher(tuned, test_items),
        name_only=evaluate_matcher(tuned, test_items, name_only=True),
        baseline=run_baseline(data.entries, tune_cases, test_cases),
    )
    if chosen.config != data.config:
        # Rewriting a 12 MB file that other processes read is avoided when nothing changed.
        write_index(
            SanctionsData(data.version, data.uk_as_of, data.ofac_as_of, data.entries, chosen.config)
        )
    latency = measure_latency(test_cases, SEED)
    metrics = build_metrics(data, chosen.config, outcomes, latency)
    report = build_report(
        chosen,
        leaders,
        seed=SEED,
        weight_search_f1=weight_search_f1,
        outcomes=outcomes,
        latency=latency,
    )
    _write_json(METRICS_PATH, metrics)
    _write_json(REPORT_PATH, report)
    return BenchResult(metrics, report)
