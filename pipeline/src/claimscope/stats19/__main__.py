"""Run the STATS19 stage: download, verify codes, clean with DuckDB, summarise."""

from __future__ import annotations

import time

from claimscope.paths import INTERIM_DIR, ensure_dirs
from claimscope.stats19.build import build_tables, connect, export_interim
from claimscope.stats19.download import GUIDE_FILENAME, download_all
from claimscope.stats19.guide import read_guide
from claimscope.stats19.lookups import verify_against_guide
from claimscope.stats19.summary import build_summary, write_summary


def main() -> None:
    started = time.perf_counter()
    ensure_dirs()
    folder = download_all()
    problems = verify_against_guide(read_guide(folder / GUIDE_FILENAME))
    if problems:
        raise SystemExit("lookups disagree with the data guide:\n" + "\n".join(problems))
    print("lookups verified against the DfT data guide")

    con = connect()
    build_tables(con, folder)
    written = export_interim(con, INTERIM_DIR)
    summary = build_summary(con)
    target = write_summary(summary)

    totals = summary.totals
    print(f"years {summary.years[0]} to {summary.years[-1]}")
    print(f"collisions {totals.collisions}, vehicles {totals.vehicles}")
    print(f"casualties {totals.casualties}")
    print(f"hexagons {len(summary.hexes)}, summary {target.stat().st_size} bytes at {target}")
    print("interim: " + ", ".join(path.name for path in written.values()))
    print(f"done in {time.perf_counter() - started:.1f}s")


if __name__ == "__main__":
    main()
