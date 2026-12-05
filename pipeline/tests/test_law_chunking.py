"""Splitting provisions into chunks, and invariants of the built corpus."""

from __future__ import annotations

import re
from datetime import date

import pytest
from pydantic import TypeAdapter

from claimscope.law.acts import ACTS, ActSpec
from claimscope.law.build import CHUNKS_PATH
from claimscope.law.chunking import TARGET_WORDS, chunk_act, chunk_provision
from claimscope.law.clml import ParsedAct, Provision, Unit
from claimscope.law.models import LawChunk

RETRIEVED = date(2026, 6, 1)
SECTION = ActSpec("ukpga/2006/35", "section", "test")
REGULATION = ActSpec("uksi/2017/692", "regulation", "test")
TITLE = "Test Act 2006"


def unit(label: str, words: int, tag: str = "w") -> Unit:
    return Unit(label, " ".join(f"{tag}{label.strip('()')}x{i}" for i in range(words)))


def provision(*units: Unit, number: str = "2") -> Provision:
    return Provision(number, "A heading", ("Part 1 Offences",), units)


def chunk(spec: ActSpec, p: Provision) -> list[LawChunk]:
    return chunk_provision(spec, TITLE, p, RETRIEVED)


def test_a_short_provision_is_one_chunk_with_a_plain_id_citation_and_url() -> None:
    (only,) = chunk(SECTION, provision(unit("(1)", 50), unit("(2)", 50)))
    assert only.id == "ukpga-2006-35:s.2"
    assert only.citation == "Test Act 2006, s.2"
    assert only.url == "https://www.legislation.gov.uk/ukpga/2006/35/section/2"
    assert (only.path, only.heading) == (("Part 1 Offences",), "A heading")
    assert (only.retrieved_on, only.act_title) == (RETRIEVED, TITLE)


def test_regulations_use_the_reg_marker() -> None:
    (only,) = chunk(REGULATION, provision(unit("", 10), number="3"))
    assert only.id == "uksi-2017-692:reg.3"
    assert only.citation == "Test Act 2006, reg.3"
    assert only.url.endswith("/uksi/2017/692/regulation/3")


def test_a_long_provision_splits_between_subsections_with_range_ids() -> None:
    units = tuple(unit(f"({n})", 100) for n in range(1, 6))
    first, second = chunk(SECTION, provision(*units))
    assert [first.id, second.id] == ["ukpga-2006-35:s.2(1)-(3)", "ukpga-2006-35:s.2(4)-(5)"]
    assert [first.citation, second.citation] == [
        "Test Act 2006, s.2(1)-(3)",
        "Test Act 2006, s.2(4)-(5)",
    ]
    assert first.url == second.url


def test_one_subsection_per_chunk_when_each_is_nearly_a_chunk() -> None:
    chunks = chunk(SECTION, provision(unit("(1)", 300), unit("(2)", 300), unit("(3)", 300)))
    assert [c.id.rsplit(":", 1)[1] for c in chunks] == ["s.2(1)", "s.2(2)", "s.2(3)"]


def test_split_chunks_hold_every_word_once_and_in_order() -> None:
    units = tuple(unit(f"({n})", 120, tag=f"u{n}") for n in range(1, 8))
    chunks = chunk(SECTION, provision(*units))
    joined = " ".join(c.text for c in chunks).split()
    assert joined == " ".join(u.text for u in units).split()
    assert all(len(c.text.split()) <= TARGET_WORDS for c in chunks)


def test_an_oversize_subsection_is_split_into_its_paragraphs_with_ordinal_ids() -> None:
    parts = tuple(unit("", 200, tag=f"p{n}") for n in range(3))
    big = Unit("(1)", " ".join(p.text for p in parts), parts)
    chunks = chunk(REGULATION, provision(big, number="3"))
    assert [c.id.rsplit(":", 1)[1] for c in chunks] == ["reg.3#1", "reg.3#2", "reg.3#3"]
    assert chunks[0].citation == "Test Act 2006, reg.3 (part 1 of 3)"
    assert chunks[2].url.endswith("/regulation/3")


def test_an_oversize_subsection_without_paragraphs_stays_whole() -> None:
    (only,) = chunk(SECTION, provision(unit("(1)", TARGET_WORDS + 200)))
    assert len(only.text.split()) == TARGET_WORDS + 200
    assert only.id == "ukpga-2006-35:s.2"


def test_loose_text_has_no_subsection_suffix() -> None:
    (only,) = chunk(SECTION, provision(unit("", 20), number="16"))
    assert only.id == "ukpga-2006-35:s.16"


def test_duplicate_chunk_ids_are_rejected() -> None:
    parsed = ParsedAct(TITLE, (provision(unit("(1)", 5)), provision(unit("(1)", 5))), {}, 0)
    with pytest.raises(ValueError, match="duplicate chunk ids"):
        chunk_act(SECTION, parsed, RETRIEVED)


def test_chunk_act_keeps_document_order() -> None:
    parsed = ParsedAct(
        TITLE, (provision(unit("(1)", 5), number="9"), provision(unit("(1)", 5), number="2")), {}, 0
    )
    assert [c.id for c in chunk_act(SECTION, parsed, RETRIEVED)] == [
        "ukpga-2006-35:s.9",
        "ukpga-2006-35:s.2",
    ]


@pytest.mark.skipif(not CHUNKS_PATH.exists(), reason="run `python -m claimscope.law build` first")
class TestBuiltCorpus:
    chunks = TypeAdapter(list[LawChunk]).validate_json(CHUNKS_PATH.read_text(encoding="utf-8"))

    def test_ids_are_unique_and_well_formed(self) -> None:
        ids = [c.id for c in self.chunks]
        assert len(ids) == len(set(ids))
        pattern = re.compile(r"^[a-z]+-\d{4}-\d+:(s|reg)\.\d+[A-Z]*(\(.+\)(-\(.+\))?|#\d+)?$")
        assert [i for i in ids if not pattern.match(i)] == []

    def test_every_configured_act_is_present(self) -> None:
        assert {c.act_id for c in self.chunks} == {spec.act_id for spec in ACTS}

    def test_text_is_clean(self) -> None:
        # The pound sign is the only legitimate non-ASCII character (money thresholds).
        pound = chr(0xA3)

        def odd(text: str) -> bool:
            return "  " in text or not text.strip() or not text.replace(pound, "").isascii()

        assert [c.id for c in self.chunks if odd(c.text)] == []
        fields = [(c.id, c.heading, c.citation, " ".join(c.path)) for c in self.chunks]
        assert [f[0] for f in fields if chr(0x2014) in "".join(f)] == []

    def test_no_chunk_is_far_over_the_target_unless_it_is_one_subsection(self) -> None:
        oversize = [c.id for c in self.chunks if len(c.text.split()) > 2 * TARGET_WORDS]
        assert oversize == []

    def test_urls_and_citations_point_at_the_provision(self) -> None:
        for c in self.chunks:
            assert c.url.startswith("https://www.legislation.gov.uk/")
            assert c.citation.startswith(c.act_title)
