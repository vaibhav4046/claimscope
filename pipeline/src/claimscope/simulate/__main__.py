"""Entry point: ``uv run python -m claimscope.simulate [audit]``."""

from __future__ import annotations

import argparse
import logging
import sys
import time
from collections.abc import Sequence
from pathlib import Path

import polars as pl

from claimscope.paths import ensure_dirs
from claimscope.simulate import params as prm
from claimscope.simulate.audit import AUDIT_PATH, run_audit
from claimscope.simulate.generate import (
    CLAIMS_PATH,
    INJECTIONS_PATH,
    UNRECORDED_PATH,
    simulate,
    write_outputs,
)


def report(claims: pl.DataFrame, seconds: float) -> None:
    fraud = claims.filter(pl.col("truth_is_fraud"))
    print(
        f"claims: {claims.height} rows, fraud {fraud.height} ({fraud.height / claims.height:.2%})"
    )
    print("typology counts and share of fraud:")
    for row in fraud.group_by("truth_typology").len().sort("len", descending=True).iter_rows():
        print(f"  {row[0]}: {row[1]} ({row[1] / fraud.height:.1%})")
    print("trap cohorts:")
    for name in prm.TRAPS:
        cohort = claims.filter(pl.col("truth_trap") == name)
        print(f"  {name}: {cohort.height} ({int(cohort['truth_is_fraud'].sum())} fraud)")
    print(f"splits: {dict(claims['split'].value_counts().iter_rows())}")
    print(f"runtime: {seconds:.1f} s")


def generate() -> None:
    started = time.perf_counter()
    simulated = simulate()
    write_outputs(simulated, CLAIMS_PATH, INJECTIONS_PATH, UNRECORDED_PATH)
    print(f"wrote {CLAIMS_PATH}, {INJECTIONS_PATH} and {UNRECORDED_PATH}")
    report(simulated.claims, time.perf_counter() - started)


def main(argv: Sequence[str] | None = None) -> int:
    """Generate the book, or with ``audit`` check the written book for label leakage. The audit
    exits with 1 when an id column or the narrative leaves its allowed band."""
    parser = argparse.ArgumentParser(prog="python -m claimscope.simulate", description=__doc__)
    parser.add_argument("command", nargs="?", choices=["generate", "audit"], default="generate")
    parser.add_argument("--claims", type=Path, default=CLAIMS_PATH, help="audit: claims parquet")
    parser.add_argument("--out", type=Path, default=AUDIT_PATH, help="audit: report path")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ensure_dirs()
    if args.command == "audit":
        return 0 if run_audit(args.claims, args.out) else 1
    generate()
    return 0


if __name__ == "__main__":
    sys.exit(main())
