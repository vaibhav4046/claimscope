"""Command line: ``uv run python -m claimscope.law build`` and ``... tune``."""

from __future__ import annotations

import argparse
import json
import math
from collections.abc import Sequence
from dataclasses import asdict

from pydantic import TypeAdapter

from claimscope.law.build import (
    CHUNKS_PATH,
    EVAL_PATH,
    GOLDEN_PATH,
    INDEX_PATH,
    METRICS_PATH,
    BuildResult,
    build,
)
from claimscope.law.config import BASELINE, RESCUE_CONFIDENCE, TUNED
from claimscope.law.evaluation import (
    CUTOFFS,
    GateReport,
    QuestionResult,
    fit_gate,
    gate_report,
    kind_table,
    load_questions,
    mean_reciprocal_rank,
    overlap_by_kind,
    recall_at,
    split_results,
)
from claimscope.law.models import LawChunk
from claimscope.law.tuning import rank_with, tune


def _scores(results: list[QuestionResult]) -> str:
    scored = [r for r in results if r.question.answerable]
    cuts = " ".join(f"recall@{k} {recall_at(scored, k):.3f}" for k in CUTOFFS)
    return f"{cuts} mrr {mean_reciprocal_rank(scored):.3f} (n={len(scored)})"


def _gate(report: GateReport) -> str:
    return (
        f"rejects {report.rejected}/{report.out_of_scope} out-of-scope, answers "
        f"{report.answered}/{report.answerable} answerable, of which "
        f"{report.answered_with_gold_in_top5}/{report.gold_in_top5} with the gold in the top 5"
    )


def _split_lines(label: str, results: list[QuestionResult]) -> list[str]:
    lines = [f"{label}: {_scores(results)}"]
    for kind, row in kind_table(results).items():
        lines.append("  " + f"{kind}: " + " ".join(f"{k} {v:.3f}" for k, v in row.items()))
    return lines


def _gate_line(
    label: str, tune: list[QuestionResult], held: list[QuestionResult], rescue: float
) -> str:
    """A gate refitted on the tune split and applied to the held-out split."""
    threshold = fit_gate(tune, rescue)
    return (
        f"{label} (score {threshold:.2f}), held-out: {_gate(gate_report(held, threshold, rescue))}"
    )


def _baseline_lines(chunks: list[LawChunk], result: BuildResult) -> list[str]:
    """The first engine (equal weights, no phrases) on the same split, with raw-score gates."""
    questions = [r.question for r in (*result.tune, *result.held_out)]
    base_tune, base_held = split_results(rank_with(BASELINE, chunks, questions))
    tune, held = list(result.tune), list(result.held_out)
    return [
        f"baseline tune: {_scores(base_tune)}",
        f"baseline held-out: {_scores(base_held)}",
        _gate_line("baseline engine, raw score gate", base_tune, base_held, math.inf),
        _gate_line("tuned engine, raw score gate", tune, held, math.inf),
        _gate_line("tuned engine, raw score gate or rescue", tune, held, RESCUE_CONFIDENCE),
    ]


def _report(result: BuildResult) -> str:
    lines = ["act | chunks | provisions | excluded | outside scope"]
    for act in result.acts:
        excluded = ", ".join(f"{why}: {n}" for why, n in sorted(act.parsed.excluded.items()))
        lines.append(
            f"{act.parsed.title} | {len(act.chunks)} | {len(act.parsed.provisions)} | "
            f"{excluded or 'none'} | {act.parsed.outside_scope}"
        )
    chunks = [chunk for act in result.acts for chunk in act.chunks]
    lines.append(f"chunks {result.metrics.chunks}, terms {len(result.index.postings)}")
    lines.extend(_baseline_lines(chunks, result))
    lines.extend(_split_lines("tuned tune", list(result.tune)))
    lines.extend(_split_lines("tuned held-out (published)", list(result.held_out)))
    lines.append(f"gate threshold {result.metrics.abstain_score:.4f} (fitted on tune)")
    for name, report in result.gate.items():
        lines.append(f"gate {name}: {_gate(report)}")
    overlap = overlap_by_kind([*result.tune, *result.held_out], {c.id: c for c in chunks})
    shares = " ".join(f"{kind} {value:.2f}" for kind, value in overlap.items())
    lines.append(f"share of question words found in the gold chunk: {shares}")
    for path in (CHUNKS_PATH, INDEX_PATH, METRICS_PATH, GOLDEN_PATH):
        lines.append(f"{path.name}: {path.stat().st_size:,} bytes")
    return "\n".join(lines)


def _tune_report() -> str:
    chunks = TypeAdapter(list[LawChunk]).validate_json(CHUNKS_PATH.read_text(encoding="utf-8"))
    questions = load_questions(EVAL_PATH, {chunk.id for chunk in chunks})
    found = tune(chunks, questions)
    return "\n".join(
        [
            f"best on tune after {found.evaluations} evaluations, tune mrr {found.tune_mrr:.4f}",
            json.dumps(asdict(found.config)),
            f"matches TUNED in config.py: {found.config == TUNED}",
        ]
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="claimscope.law", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build_parser = commands.add_parser("build", help="fetch, chunk, index and evaluate")
    build_parser.add_argument(
        "--refresh", action="store_true", help="download the XML again instead of using the cache"
    )
    commands.add_parser("tune", help="search retrieval settings on the tune split only")
    args = parser.parse_args(argv)
    print(_tune_report() if args.command == "tune" else _report(build(refresh=args.refresh)))
    return 0
