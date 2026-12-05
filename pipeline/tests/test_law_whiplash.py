"""The Whiplash Injury Regulations 2021 (as made) are in the corpus with the real tariff table."""

from __future__ import annotations

import pytest
from pydantic import TypeAdapter

from claimscope.law.build import CHUNKS_PATH, EVAL_PATH
from claimscope.law.models import EvalQuestion, LawChunk

# Original 2021 amounts, whiplash only then with a minor psychological injury, by duration band.
TARIFF = (
    ("Not more than 3 months", "\u00a3240", "\u00a3260"),
    ("More than 3 months, but not more than 6 months", "\u00a3495", "\u00a3520"),
    ("More than 6 months, but not more than 9 months", "\u00a3840", "\u00a3895"),
    ("More than 9 months, but not more than 12 months", "\u00a31,320", "\u00a31,390"),
    ("More than 12 months, but not more than 15 months", "\u00a32,040", "\u00a32,125"),
    ("More than 15 months, but not more than 18 months", "\u00a33,005", "\u00a33,100"),
    ("More than 18 months, but not more than 24 months", "\u00a34,215", "\u00a34,345"),
)


@pytest.fixture(scope="module")
def chunks() -> dict[str, LawChunk]:
    if not CHUNKS_PATH.exists():
        pytest.skip("run `python -m claimscope.law build` first")
    loaded = TypeAdapter(list[LawChunk]).validate_json(CHUNKS_PATH.read_text(encoding="utf-8"))
    return {chunk.id: chunk for chunk in loaded}


def test_regulation_2_carries_every_band_of_the_original_tariff(
    chunks: dict[str, LawChunk],
) -> None:
    text = chunks["uksi-2021-642:reg.2"].text
    for band, plain, with_psychological in TARIFF:
        assert f"{band} {plain} {with_psychological}" in text


def test_the_regulations_are_cited_and_linked_as_made(chunks: dict[str, LawChunk]) -> None:
    ids = sorted(i for i in chunks if i.startswith("uksi-2021-642:"))
    assert ids == [
        "uksi-2021-642:reg.1",
        "uksi-2021-642:reg.2",
        "uksi-2021-642:reg.3",
        "uksi-2021-642:reg.4(1)",
        "uksi-2021-642:reg.4(2)-(3)",
    ]
    reg2 = chunks["uksi-2021-642:reg.2"]
    assert reg2.citation == "Whiplash Injury Regulations 2021 (as made), reg.2"
    assert reg2.url == "https://www.legislation.gov.uk/uksi/2021/642/regulation/2/made"
    assert "uplifted" not in reg2.text


def test_the_eval_measures_the_new_source_with_at_least_fifteen_investigator_questions() -> None:
    questions = TypeAdapter(list[EvalQuestion]).validate_json(EVAL_PATH.read_text(encoding="utf-8"))
    about_tariff = [
        q for q in questions if any(g.startswith("uksi-2021-642:") for g in q.gold_chunk_ids)
    ]
    assert len(about_tariff) >= 15
    assert all(q.kind == "investigator" and q.evidence for q in about_tariff)
    assert sum(q.gold_chunk_ids == ("uksi-2021-642:reg.2",) for q in about_tariff) >= 8
