"""Payee screening for each shipped case, mirroring the harness tool.

web/lib/harness/tools/network.ts builds the screening request from a case with payeeRequest:
the payee name, screened as a person with the claimant's birth year when the payee is the
claimant, as an organisation otherwise, with country GB when the postcode district looks like a
UK one. This module builds the same request and runs the AML stage's own matcher, so the stored
screening equals what the harness would compute live.
"""

from __future__ import annotations

import re
from pathlib import Path

from claimscope.aml.index_io import read_index
from claimscope.aml.match import Matcher, ScreenRequest, result_to_json
from claimscope.models.constants import SANCTIONS_INDEX_PATH

UK_POSTCODE_DISTRICT = re.compile(r"^[A-Z]{1,2}\d[A-Z\d]?$")


def payee_request(
    payee_name: str, claimant_name: str, postcode_district: str, dob_year: int | None
) -> ScreenRequest:
    country = "GB" if UK_POSTCODE_DISTRICT.match(postcode_district.strip().upper()) else None
    is_claimant = payee_name.strip().lower() == claimant_name.strip().lower()
    return ScreenRequest(
        name=payee_name,
        dob_year=dob_year if is_claimant else None,
        country=country,
        type="person" if is_claimant else "organisation",
    )


class Screener:
    """The sanctions matcher plus a cache, because the same payee recurs across claims."""

    def __init__(self, path: Path = SANCTIONS_INDEX_PATH) -> None:
        data = read_index(path)
        self.matcher = Matcher(data.entries, data.config)
        self._cache: dict[ScreenRequest, dict[str, object]] = {}

    def screen(self, request: ScreenRequest) -> dict[str, object]:
        if request not in self._cache:
            self._cache[request] = result_to_json(self.matcher.screen(request))
        return self._cache[request]
