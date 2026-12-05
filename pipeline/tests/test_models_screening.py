"""The payee screening request mirrors web/lib/harness/tools/network.ts payeeRequest."""

from __future__ import annotations

from claimscope.models.screening import payee_request


def test_a_claimant_payee_is_screened_as_a_person_with_the_birth_year() -> None:
    request = payee_request("Alex Person", "alex person", "SW1A", 1980)
    assert request.type == "person"
    assert request.dob_year == 1980
    assert request.country == "GB"


def test_a_third_party_payee_is_an_organisation_without_a_birth_year() -> None:
    request = payee_request("Fast Fix Ltd", "Alex Person", "M1", 1980)
    assert request.type == "organisation"
    assert request.dob_year is None
    assert request.country == "GB"


def test_a_district_that_is_not_uk_shaped_gets_no_country() -> None:
    assert payee_request("Alex Person", "Alex Person", "Unknown", None).country is None
    assert payee_request("Alex Person", "Alex Person", " ec1a ", None).country == "GB"
