"""Measure the TypeScript matcher's latency in Node over benchmark queries."""

from __future__ import annotations

import json
import random
import shutil
import subprocess
from dataclasses import dataclass

from claimscope.aml.cases import QueryCase
from claimscope.aml.match import request_to_json
from claimscope.paths import INTERIM_DIR, REPO_ROOT

WEB_DIR = REPO_ROOT / "web"
QUERIES_PATH = INTERIM_DIR / "aml_latency_queries.json"
QUERY_COUNT = 200
TIMEOUT_SECONDS = 600


@dataclass(frozen=True)
class Latency:
    p50: float
    p95: float
    load_ms: float
    cold_start_ms: float
    queries: int


def measure_latency(cases: list[QueryCase], seed: int) -> Latency:
    """Time `screenName` for a seeded sample of benchmark queries (index already built)."""
    sample = random.Random(seed).sample(cases, min(QUERY_COUNT, len(cases)))
    QUERIES_PATH.parent.mkdir(parents=True, exist_ok=True)
    QUERIES_PATH.write_text(
        json.dumps([request_to_json(c.request) for c in sample]), encoding="utf-8"
    )
    pnpm = shutil.which("pnpm")
    if pnpm is None:
        raise RuntimeError("pnpm is not on PATH; it is needed to run the TypeScript latency probe")
    completed = subprocess.run(
        [pnpm, "exec", "tsx", "lib/aml/latency-probe.ts", str(QUERIES_PATH)],
        cwd=WEB_DIR,
        capture_output=True,
        text=True,
        timeout=TIMEOUT_SECONDS,
        check=False,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"latency probe failed:\n{completed.stderr}")
    payload = json.loads(completed.stdout.strip().splitlines()[-1])
    return Latency(
        p50=float(payload["p50"]),
        p95=float(payload["p95"]),
        load_ms=float(payload["loadMs"]),
        cold_start_ms=float(payload["coldStartMs"]),
        queries=int(payload["queries"]),
    )
