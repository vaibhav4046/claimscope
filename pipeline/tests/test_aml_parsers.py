"""Parsers for the UK and OFAC lists, run on small hand-made files in the real formats."""

from __future__ import annotations

from pathlib import Path

import pytest

from claimscope.aml.common import (
    build_names,
    clean_text,
    parse_day_month_year,
    years_in,
)
from claimscope.aml.countries import country_code, to_alpha2
from claimscope.aml.ofac import parse_ofac
from claimscope.aml.uk import parse_uk, short_regime

UK_XML = """<?xml version="1.0" encoding="utf-8"?>
<Designations>
  <DateGenerated>02/12/2026</DateGenerated>
  <Designation>
    <DateDesignated>29/06/2012</DateDesignated>
    <UniqueID>TST0001</UniqueID>
    <Names>
      <Name><Name1>BORIS</Name1><Name2>IVANOVICH</Name2><Name6>KARELIN</Name6>
        <NameType>Primary Name</NameType></Name>
      <Name><Name6>Bob Karelin</Name6><NameType>Alias</NameType>
        <AliasStrength>Low quality</AliasStrength></Name>
      <Name><Name6>Boris Karelin</Name6><NameType>Alias</NameType>
        <AliasStrength>Good quality</AliasStrength></Name>
      <Name><Name6>BORIS  KARELIN</Name6><NameType>Alias</NameType></Name>
    </Names>
    <RegimeName>The Russia (Sanctions) (EU Exit) Regulations 2019</RegimeName>
    <IndividualEntityShip>Individual</IndividualEntityShip>
    <Addresses><Address><AddressCountry>Russia</AddressCountry></Address></Addresses>
    <IndividualDetails><Individual>
      <DOBs><DOB>12/03/1961</DOB><DOB>dd/mm/1962</DOB></DOBs>
      <Nationalities><Nationality>Belarus</Nationality></Nationalities>
    </Individual></IndividualDetails>
  </Designation>
  <Designation>
    <UniqueID>TST0002</UniqueID>
    <Names/>
  </Designation>
  <Designation>
    <UniqueID>TST0003</UniqueID>
    <Names><Name><Name6>North Star Shipping</Name6><NameType>Primary Name</NameType></Name></Names>
    <IndividualEntityShip>Ship</IndividualEntityShip>
  </Designation>
</Designations>
"""

SDN_HEADERLESS = (
    '1234,"SMITH, John Quincy","individual","SDGT] [IRGC","-0- ","-0- ","-0- ","-0- ","-0- ",'
    '"-0- ","-0- ","DOB 12 Mar 1970; alt. DOB 1971; nationality Iran; Gender Male"\r\n'
    '36,"AEROCARIBBEAN AIRLINES","-0- ","CUBA","-0- ","-0- ","-0- ","-0- ","-0- ","-0- ",'
    '"-0- ","-0- "\r\n'
)
ALT = '1234,5678,"aka","SMYTH, Jon","-0- "\r\n1234,5679,"aka","-0- ","-0- "\r\n'
ADD = '1234,111,"1 Main St","Tehran","Iran","-0- "\r\n'
# Built from code points so the file holds no characters that look like Latin letters.
CYRILLIC_BORIS_KARELIN = "".join(
    map(
        chr,
        (0x411, 0x43E, 0x440, 0x438, 0x441, 0x20, 0x41A, 0x430, 0x440, 0x435, 0x43B, 0x438, 0x43D),
    )
)


def test_parse_uk_reads_names_identifiers_and_skips_unusable_designations(tmp_path: Path) -> None:
    path = tmp_path / "uk.xml"
    path.write_text(UK_XML, encoding="utf-8")

    entries, as_of = parse_uk(path)

    assert as_of == "2026-12-02"
    assert [e.id for e in entries] == ["UK:TST0001", "UK:TST0003"]
    person, ship = entries
    assert (person.type, ship.type) == ("person", "vessel")
    assert person.primary_name == "BORIS IVANOVICH KARELIN"
    assert [(n.normalised, n.kind) for n in person.names] == [
        ("boris ivanovich karelin", "primary"),
        ("bob karelin", "weak_alias"),
        ("boris karelin", "alias"),
    ]
    assert person.dob_years == (1961, 1962)
    assert person.countries == ("BY", "RU")
    assert person.programs == ("Russia",)
    assert person.designated_on == "2012-06-29"
    assert ship.designated_on is None


def test_parse_uk_rejects_a_file_without_generation_date(tmp_path: Path) -> None:
    path = tmp_path / "uk.xml"
    path.write_text("<Designations><Designation/></Designations>", encoding="utf-8")
    with pytest.raises(ValueError, match="DateGenerated"):
        parse_uk(path)


def test_parse_uk_rejects_a_file_without_designations(tmp_path: Path) -> None:
    path = tmp_path / "uk.xml"
    path.write_text(
        "<Designations><DateGenerated>02/12/2026</DateGenerated></Designations>", encoding="utf-8"
    )
    with pytest.raises(ValueError, match="no designations"):
        parse_uk(path)


def _write_ofac(tmp_path: Path, sdn: str = SDN_HEADERLESS) -> tuple[Path, Path, Path]:
    paths = (tmp_path / "sdn.csv", tmp_path / "alt.csv", tmp_path / "add.csv")
    for path, text in zip(paths, (sdn, ALT, ADD), strict=True):
        path.write_bytes(text.encode("latin-1"))
    return paths


def test_parse_ofac_flips_names_and_pulls_identifiers_from_remarks(tmp_path: Path) -> None:
    entries = parse_ofac(*_write_ofac(tmp_path))

    assert [e.id for e in entries] == ["OFAC:1234", "OFAC:36"]
    person, company = entries
    assert person.type == "person"
    assert person.primary_name == "John Quincy SMITH"
    assert [n.normalised for n in person.names] == ["john quincy smith", "jon smyth"]
    assert person.dob_years == (1970, 1971)
    assert person.countries == ("IR",)
    assert person.programs == ("SDGT", "IRGC")
    assert person.designated_on is None
    assert person.source_url.endswith("id=1234")
    assert company.type == "organisation"
    assert company.countries == ()


def test_parse_ofac_skips_the_lone_control_character_that_ends_real_exports(tmp_path: Path) -> None:
    empty = ",".join(['"-0- "'] * 8)
    filler = "".join(f'{n},"ORG {n}","-0- ","CUBA",{empty}\r\n' for n in range(200))
    entries = parse_ofac(*_write_ofac(tmp_path, filler + chr(0x1A)))
    assert len(entries) == 200


def test_parse_ofac_rejects_a_mostly_malformed_file(tmp_path: Path) -> None:
    broken = SDN_HEADERLESS + "\r\n".join(["only,two"] * 5)
    with pytest.raises(ValueError, match="malformed"):
        parse_ofac(*_write_ofac(tmp_path, broken))


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("The Russia (Sanctions) (EU Exit) Regulations 2019", "Russia"),
        ("The Global Human Rights Sanctions Regulations 2020", "Global Human Rights"),
        (
            "The ISIL (Da'esh) and Al-Qaida (United Nations Sanctions) (EU Exit) Regulations 2019",
            "ISIL (Da'esh) and Al-Qaida (United Nations)",
        ),
    ],
)
def test_short_regime(raw: str, expected: str) -> None:
    assert short_regime(raw) == expected


@pytest.mark.parametrize(
    ("raw", "alpha2", "kept"),
    [
        ("United Kingdom", "GB", "GB"),
        ("Russian Federation", "RU", "RU"),
        ("now Ukraine", "UA", "UA"),
        ("Syria.", "SY", "SY"),
        ("-0-", None, None),
        ("", None, None),
        ("FORMER USSR", None, "FORMER USSR"),
    ],
)
def test_country_mapping_keeps_unresolved_text_but_not_blanks(
    raw: str, alpha2: str | None, kept: str | None
) -> None:
    assert to_alpha2(raw) == alpha2
    assert country_code(raw) == kept


def test_clean_text_replaces_dashes_and_collapses_whitespace() -> None:
    em, en = chr(0x2014), chr(0x2013)
    assert clean_text(f"a{em}b  c{en}d\n e") == "a-b c-d e"


def test_years_and_dates() -> None:
    texts = ["1952", "Between 1960 and 1962", "dd/mm/1975", "9999"]
    assert years_in(texts) == (1952, 1960, 1962, 1975)
    assert parse_day_month_year("02/12/2026") == "2026-12-02"
    assert parse_day_month_year("32/13/2026") is None
    assert parse_day_month_year("") is None


def test_build_names_dedupes_on_normalised_form_and_demotes_one_word_aliases() -> None:
    names = build_names(
        [
            ("Boris Karelin", "primary"),
            ("BORIS  KARELIN", "alias"),
            (CYRILLIC_BORIS_KARELIN, "original_script"),
            ("Karelin", "alias"),
            ("  ", "alias"),
        ]
    )
    assert [(n.normalised, n.kind) for n in names] == [
        ("boris karelin", "primary"),
        ("karelin", "weak_alias"),
    ]
