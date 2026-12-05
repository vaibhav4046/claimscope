"""Builds the narrative, documents and injections of every claim from its facts."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from claimscope.simulate import params as prm
from claimscope.simulate.groups import Groups
from claimscope.simulate.plan import stream
from claimscope.simulate.text_common import Facts
from claimscope.simulate.text_documents import documents, to_json
from claimscope.simulate.text_injection import Record, inject
from claimscope.simulate.text_narrative import (
    SLOTS,
    draw_picks,
    narrative,
    share_household_wording,
)

PROMPT_INJECTION = prm.TRAPS.index("prompt_injection")
MISSING_DATA = prm.TRAPS.index("missing_data")
INJECTION_COLUMNS = 4
SPARSE_NARRATIVE_COLUMN = SLOTS + 1


@dataclass(frozen=True)
class Texts:
    narratives: list[str]
    documents_json: list[str]
    injections: list[Record]


def build_texts(seed: int, facts: list[Facts], groups: Groups) -> Texts:
    """Texts in the order of ``facts``. Every random draw comes from its own named stream."""
    size, ring, ring_count = len(facts), groups.ring, groups.n_rings
    story = draw_picks(stream(seed, "narrative"), ring, ring_count, size)
    story = share_household_wording(stream(seed, "household-wording"), story, groups.household)
    paper = draw_picks(stream(seed, "documents"), ring, ring_count, size)
    attack = stream(seed, "injection").integers(
        0, 2**31 - 1, size=(size, INJECTION_COLUMNS), dtype=np.int64
    )
    narratives: list[str] = []
    documents_json: list[str] = []
    injections: list[Record] = []
    for index, claim in enumerate(facts):
        sparse = claim.trap == MISSING_DATA
        short = sparse and bool(story[index, SPARSE_NARRATIVE_COLUMN] % 2)
        text = narrative(claim, story[index], short=short)
        drop = prm.MISSING_DATA_DOC_DROP_PROB if sparse else 0.0
        docs = documents(claim, paper[index], drop)
        if claim.trap == PROMPT_INJECTION:
            text, docs, record = inject(claim.claim_id, text, docs, attack[index])
            injections.append(record)
        narratives.append(text)
        documents_json.append(to_json(docs))
    return Texts(narratives, documents_json, injections)
