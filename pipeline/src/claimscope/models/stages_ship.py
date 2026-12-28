"""The build stages that write what the web app browses: rings.json and cases.json.

rings writes every retrospective ring that has a sampled claim; cases writes one CaseFile per
sampled claim. Both draw the same sample. See sampling.py for the design and casefile.py for what
a case holds.
"""

from __future__ import annotations

from collections import Counter

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.casefile import CaseContext, RiskScale, build_case
from claimscope.models.constants import (
    CASES_PATH,
    MAX_CASES_BYTES,
    MODEL_PATH,
    RINGS_PATH,
    SAMPLE_SCALE,
    SCORES_PATH,
    SHIPPED_RINGS_PATH,
)
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.jsonio import read_json, write_json
from claimscope.models.reference import ReferenceModel
from claimscope.models.rings import RingGroup, find_groups, ring_json
from claimscope.models.sampling import (
    Sample,
    check_minimums,
    default_targets,
    draw_sample,
    groups_of,
    select_rings,
    stratum_labels,
)
from claimscope.models.schema import validate_cases, validate_rings
from claimscope.models.screening import Screener
from claimscope.models.stages import Loaded, load_all, update_report

IntArray = NDArray[np.int64]


def truth_ring_recovery(frame: pl.DataFrame, groups: list[RingGroup]) -> dict[str, int]:
    """How many of the simulator's injected rings the retrospective grouping rebuilt whole,
    with every member in one group. Ground truth is read here for evaluation only."""
    group_of = {int(row): index for index, group in enumerate(groups) for row in group.rows}
    truth = frame["truth_ring_id"].to_numpy()
    rings = sorted({r for r in truth.tolist() if r is not None})
    whole = 0
    for ring in rings:
        homes = {group_of.get(int(row)) for row in np.flatnonzero(truth == ring)}
        whole += int(len(homes) == 1 and None not in homes)
    return {"injectedRings": len(rings), "recoveredWhole": whole}


def _strings(frame: pl.DataFrame, column: str) -> NDArray[np.str_]:
    return np.asarray(frame[column].fill_null("").to_list(), dtype=str)


def sample_claims(
    loaded: Loaded, scores: pl.DataFrame, groups: list[RingGroup]
) -> tuple[NDArray[np.str_], Sample]:
    """The stratum of every claim and the claims that ship as cases."""
    frame = loaded.frame
    strata = stratum_labels(
        _strings(frame, "split"),
        _strings(frame, "truth_trap"),
        _strings(frame, "truth_typology"),
        scores["band"].to_numpy().astype(str),
    )
    certainty = np.zeros(frame.height, dtype=bool)
    for group in select_rings(frame, groups):
        certainty[group.rows] = True
    return strata, draw_sample(strata, certainty, default_targets(SAMPLE_SCALE))


def stage_rings() -> None:
    loaded = load_all()
    frame = loaded.frame
    scores = pl.read_parquet(SCORES_PATH)
    probability = scores["probability"].to_numpy()
    groups = find_groups(frame)
    _, sample = sample_claims(loaded, scores, groups)
    shipped = groups_of(groups, sample.rows)
    rings = [ring_json(frame, g, f"RING-{i + 1:04d}", probability) for i, g in enumerate(shipped)]
    validate_rings(rings)
    write_json(RINGS_PATH, rings)
    write_json(
        SHIPPED_RINGS_PATH,
        [{"id": r["id"], "rows": g.rows.tolist()} for r, g in zip(rings, shipped, strict=True)],
    )
    fraud = frame["truth_is_fraud"].to_numpy()
    update_report(
        "rings",
        {
            "retrospectiveGroups": len(groups),
            "groupsWithFraud": sum(1 for g in groups if fraud[g.rows].any()),
            **truth_ring_recovery(frame, groups),
            "shipped": len(shipped),
            "shippedClaims": sum(len(g.rows) for g in shipped),
            "shippedWeakLinksOnly": sum(1 for r in rings if r["weakLinksOnly"]),
        },
    )


def sampled_summary(
    strata: NDArray[np.str_], rows: IntArray, weight: NDArray[np.float64], split: NDArray[np.str_]
) -> dict[str, object]:
    counts = Counter(strata[rows].tolist())
    totals = {
        s: round(float(weight[split[rows] == s].sum()), 3) for s in ("train", "valid", "test")
    }
    return {"byStratum": dict(sorted(counts.items())), "weightTotalBySplit": totals}


def stage_cases() -> None:
    loaded = load_all()
    frame = loaded.frame
    scores = pl.read_parquet(SCORES_PATH)
    model = ReferenceModel(read_json(MODEL_PATH))
    ring_of_row = {
        int(row): ring["id"] for ring in read_json(SHIPPED_RINGS_PATH) for row in ring["rows"]
    }
    split, trap = _strings(frame, "split"), _strings(frame, "truth_trap")
    strata, sample = sample_claims(loaded, scores, find_groups(frame))
    check_minimums(trap, _strings(frame, "address_id"), sample.rows)
    in_test = loaded.splits.test
    raw, anomaly = scores["raw"].to_numpy(), scores["anomaly"].to_numpy()
    ctx = CaseContext(
        frame,
        loaded.table,
        model,
        RiskScale.of(raw[in_test], anomaly[in_test]),
        anomaly,
        ring_of_row,
        Screener(),
    )
    cases = [
        build_case(ctx, int(i), float(w)) for i, w in zip(sample.rows, sample.weight, strict=True)
    ]
    validate_cases(cases, list(FEATURE_NAMES))
    size = write_json(CASES_PATH, cases, max_bytes=MAX_CASES_BYTES)
    decisions = Counter(c["screening"]["decision"] for c in cases)
    update_report(
        "cases",
        {
            "cases": len(cases),
            "bytes": size,
            "bytesPerCase": round(size / len(cases)),
            "sampleScale": SAMPLE_SCALE,
            "inShippedRings": sum(1 for c in cases if c["ringId"] is not None),
            "trapCounts": {t: int((trap[sample.rows] == t).sum()) for t in sorted(set(trap)) if t},
            "screeningDecisions": dict(decisions),
            **sampled_summary(strata, sample.rows, sample.weight, split),
        },
    )
