"""Which provisions of each Act are kept, and how their ids and links are formed."""

from __future__ import annotations

import pytest

from claimscope.law.acts import ACTS, ActSpec

RANGED = ActSpec("ukpga/2018/13", "section", "test", ((1, 17), (21, 21)), skip=("17B",))


def test_act_id_marker_and_urls() -> None:
    fraud = ActSpec("ukpga/2006/35", "section", "test")
    regs = ActSpec("uksi/2017/692", "regulation", "test")
    assert fraud.act_id == "ukpga-2006-35"
    assert (fraud.marker, regs.marker) == ("s", "reg")
    assert fraud.url == "https://www.legislation.gov.uk/ukpga/2006/35"
    assert fraud.data_url == "https://www.legislation.gov.uk/ukpga/2006/35/data.xml"
    assert fraud.provision_url("2") == "https://www.legislation.gov.uk/ukpga/2006/35/section/2"
    assert regs.provision_url("3") == "https://www.legislation.gov.uk/uksi/2017/692/regulation/3"


@pytest.mark.parametrize(
    ("number", "expected"),
    [
        ("1", True),
        ("17", True),
        ("17A", True),
        ("17B", False),
        ("18", False),
        ("21", True),
        ("21ZA", True),
        ("22", False),
        ("0", False),
        ("Z1", False),
        ("", False),
    ],
)
def test_includes_follows_integer_ranges_letters_and_skip(number: str, expected: bool) -> None:
    assert RANGED.includes(number) is expected


def test_no_ranges_means_the_whole_body() -> None:
    whole = ActSpec("ukpga/2006/35", "section", "test")
    assert whole.includes("2")
    assert whole.includes("999A")


def test_every_configured_act_has_a_unique_id() -> None:
    ids = [spec.act_id for spec in ACTS]
    assert len(ids) == len(set(ids)) == 11


def test_as_made_text_has_its_own_data_and_provision_links() -> None:
    made = ActSpec("uksi/2021/642", "regulation", "test", as_made=True)
    assert made.url == "https://www.legislation.gov.uk/uksi/2021/642/made"
    assert made.data_url == "https://www.legislation.gov.uk/uksi/2021/642/made/data.xml"
    assert (
        made.provision_url("2") == "https://www.legislation.gov.uk/uksi/2021/642/regulation/2/made"
    )
    assert made.act_id == "uksi-2021-642"


def test_the_whiplash_regulations_are_configured_as_made() -> None:
    (spec,) = [s for s in ACTS if s.key == "uksi/2021/642"]
    assert spec.as_made
    assert spec.title_override == "Whiplash Injury Regulations 2021 (as made)"
