"""Write the Power BI data and project: ``uv run python -m claimscope.powerbi``.

Needs the built claims book, the model stage and the PyTorch comparison. The claims are
simulated.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Sequence
from pathlib import Path

from claimscope.paths import REPO_ROOT
from claimscope.powerbi.export import (
    NONE,
    check_keys,
    expected_values,
    load_and_build,
    write_csv_gz,
)
from claimscope.powerbi.project import write_project
from claimscope.powerbi.schema import TABLES

OUT = REPO_ROOT / "powerbi"
COMPARISON = REPO_ROOT / "pipeline" / "eval" / "pytorch_comparison.json"


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m claimscope.powerbi", description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument(
        "--project-only", action="store_true", help="rewrite the report files, keep the data"
    )
    args = parser.parse_args(argv)
    write_project(args.out)
    if args.project_only:
        return
    tables = load_and_build(COMPARISON)
    check_keys(tables)
    for spec in TABLES:
        write_csv_gz(tables[spec.name], args.out / "data" / spec.file)
        print(f"{spec.name}: {tables[spec.name].height} rows")
    linked = tables["FactClaim"].join(tables["FactOutcome"], on="claim_id")
    linked = linked.filter(linked["ring_id"] != NONE)
    print(f"claims in a ring: {linked.height}, fraud (simulated): {linked['is_fraud'].sum()}")
    values = expected_values(tables)
    (args.out / "expected_values.json").write_text(
        json.dumps(values, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
