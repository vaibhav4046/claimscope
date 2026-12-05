"""Build the statute corpus, its BM25 index, evaluation metrics and the parity fixture."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from claimscope.law.acts import ACTS
from claimscope.law.bm25 import Bm25Engine, build_index
from claimscope.law.chunking import chunk_act
from claimscope.law.clml import ParsedAct, parse_act
from claimscope.law.config import RESCUE_CONFIDENCE, TUNED
from claimscope.law.evaluation import (
    GateReport,
    QuestionResult,
    check_evidence,
    fit_gate,
    gate_report,
    load_questions,
    rank_questions,
    split_results,
    summarise,
)
from claimscope.law.golden import build_golden
from claimscope.law.ingest import RawAct, fetch_act, record_act
from claimscope.law.models import ActCount, LawChunk, LawIndex, LawMetrics
from claimscope.manifest import utc_now_iso
from claimscope.paths import REPO_ROOT, WEB_DATA_DIR, ensure_dirs

EVAL_PATH = REPO_ROOT / "pipeline" / "eval" / "law_questions.json"
GOLDEN_PATH = REPO_ROOT / "web" / "tests" / "fixtures" / "law_golden.json"
CHUNKS_PATH = WEB_DATA_DIR / "law_chunks.json"
INDEX_PATH = WEB_DATA_DIR / "law_index.json"
METRICS_PATH = WEB_DATA_DIR / "metrics_law.json"


@dataclass(frozen=True)
class ActResult:
    raw: RawAct
    parsed: ParsedAct
    chunks: tuple[LawChunk, ...]


@dataclass(frozen=True)
class BuildResult:
    """``metrics`` holds the held-out numbers, the only ones not used to choose any setting."""

    acts: tuple[ActResult, ...]
    index: LawIndex
    metrics: LawMetrics
    tune: tuple[QuestionResult, ...]
    held_out: tuple[QuestionResult, ...]
    gate: dict[str, GateReport]


def build_corpus(*, refresh: bool = False) -> list[ActResult]:
    """Fetch, parse and chunk every configured Act, and record each source in the manifest.

    The in-force date is the day the XML was retrieved, so a cached file always yields the
    same corpus.
    """
    results: list[ActResult] = []
    for spec in ACTS:
        raw = fetch_act(spec, refresh=refresh)
        retrieved_on: date = raw.retrieved_at.date()
        parsed = parse_act(raw.path.read_bytes(), spec, retrieved_on)
        chunks = tuple(chunk_act(spec, parsed, retrieved_on))
        record_act(raw, parsed.title, len(chunks))
        results.append(ActResult(raw, parsed, chunks))
    return results


def _write_json(path: Path, payload: object, *, indent: int | None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    separators = (",", ": ") if indent else (",", ":")
    text = json.dumps(payload, indent=indent, separators=separators, ensure_ascii=False)
    path.write_text(text + "\n", encoding="utf-8")


def _dump(model: BaseModel) -> dict[str, Any]:
    return model.model_dump(by_alias=True, mode="json")


def build(*, refresh: bool = False) -> BuildResult:
    """Run the whole stage and write the three web artifacts and the parity fixture."""
    ensure_dirs()
    acts = build_corpus(refresh=refresh)
    chunks = [chunk for act in acts for chunk in act.chunks]
    index = build_index(chunks, utc_now_iso(), TUNED)
    engine = Bm25Engine(index, TUNED.phrase_weight)

    questions = load_questions(EVAL_PATH, {chunk.id for chunk in chunks})
    check_evidence(questions, chunks)
    tune, held_out = split_results(rank_questions(engine, chunks, questions))
    threshold = fit_gate(tune)
    metrics = LawMetrics(
        generatedAt=utc_now_iso(),
        chunks=len(chunks),
        acts=tuple(
            ActCount(actId=act.raw.spec.act_id, title=act.parsed.title, chunks=len(act.chunks))
            for act in acts
        ),
        eval=summarise(held_out),
        abstainScore=threshold,
    )

    _write_json(CHUNKS_PATH, [_dump(chunk) for chunk in chunks], indent=1)
    _write_json(INDEX_PATH, _dump(index), indent=None)
    _write_json(METRICS_PATH, _dump(metrics), indent=2)
    golden = build_golden(
        chunks,
        engine,
        questions,
        abstain_score=threshold,
        phrase_weight=TUNED.phrase_weight,
        rescue=RESCUE_CONFIDENCE,
    )
    _write_json(GOLDEN_PATH, golden, indent=None)
    return BuildResult(
        tuple(acts),
        index,
        metrics,
        tuple(tune),
        tuple(held_out),
        {"tune": gate_report(tune, threshold), "held_out": gate_report(held_out, threshold)},
    )
