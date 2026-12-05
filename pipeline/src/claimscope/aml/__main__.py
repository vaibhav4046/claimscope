"""Command line: `uv run python -m claimscope.aml <command>`.

build    ingest (cached), parse, write sanctions_index.json, live.json and the collision pool
refresh  redownload the lists, then build
bench    tune the matcher, benchmark it, write metrics_aml.json (needs a built index and pnpm)
golden   regenerate web/tests/fixtures/aml_golden.json from the current index
all      build, bench, golden in order
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Callable, Sequence

from claimscope.aml.bench import REPORT_PATH, run_bench
from claimscope.aml.build import BuildReport, build
from claimscope.aml.golden import write_golden


def _print_build(report: BuildReport) -> None:
    print(
        f"index {report.version}: {report.entries} entries "
        f"(UK {report.uk_entries}, OFAC {report.ofac_entries}), {report.names} names, "
        f"{report.index_bytes / 1e6:.1f} MB; collision pool {report.pool_items} items"
    )


def _run_build() -> None:
    _print_build(build())


def _run_refresh() -> None:
    _print_build(build(force_download=True))


def _run_bench() -> None:
    result = run_bench()
    print(json.dumps(result.metrics, indent=2))
    print(f"full report: {REPORT_PATH}")


def _run_golden() -> None:
    counts = write_golden()
    print(f"golden vectors: {counts} (total {sum(counts.values())})")


def _run_all() -> None:
    _run_build()
    _run_bench()
    _run_golden()


COMMANDS: dict[str, Callable[[], None]] = {
    "build": _run_build,
    "refresh": _run_refresh,
    "bench": _run_bench,
    "golden": _run_golden,
    "all": _run_all,
}


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="claimscope.aml", description=__doc__)
    parser.add_argument("command", choices=sorted(COMMANDS))
    args = parser.parse_args(argv)
    COMMANDS[args.command]()
    return 0


if __name__ == "__main__":
    sys.exit(main())
