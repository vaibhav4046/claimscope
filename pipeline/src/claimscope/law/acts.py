"""The legislation ClaimScope indexes, and which provisions of each Act are kept.

Text comes from legislation.gov.uk (The National Archives) as CLML, the site's XML, under the
Open Government Licence v3.0. Scope is chosen for what a UK motor claims investigator needs:
fraud, misrepresentation, fraudulent claims, money laundering, sanctions, and compulsory
insurance.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

SITE = "https://www.legislation.gov.uk"
LICENCE = "Open Government Licence v3.0"
ATTRIBUTION = (
    "Contains public sector information licensed under the Open Government Licence v3.0. "
    "Source: legislation.gov.uk, The National Archives."
)

_LEADING_NUMBER = re.compile(r"\d+")


@dataclass(frozen=True)
class ActSpec:
    """One Act or statutory instrument and the numbered provisions kept from it.

    ``as_made`` selects the original enacted text instead of the latest revised text. It is for
    instruments whose amounts were later replaced and whose original amounts are the ones that
    applied to the cases being studied.
    """

    key: str
    kind: Literal["section", "regulation"]
    scope: str
    ranges: tuple[tuple[int, int], ...] = ()
    skip: tuple[str, ...] = ()
    title_override: str | None = None
    as_made: bool = False

    @property
    def act_id(self) -> str:
        return self.key.replace("/", "-")

    @property
    def marker(self) -> str:
        """Short prefix used in ids and citations, for example ``s`` in ``s.2``."""
        return "s" if self.kind == "section" else "reg"

    @property
    def url(self) -> str:
        return f"{SITE}/{self.key}/made" if self.as_made else f"{SITE}/{self.key}"

    @property
    def data_url(self) -> str:
        return f"{self.url}/data.xml"

    def provision_url(self, number: str) -> str:
        if self.as_made:
            return f"{SITE}/{self.key}/{self.kind}/{number}/made"
        return f"{self.url}/{self.kind}/{number}"

    def includes(self, number: str) -> bool:
        """True when ``number`` ("303Z1", "17A") falls in a kept range.

        Letter-suffixed provisions follow their integer: 17A is kept whenever 17 is inside a
        range, which matches how the Acts insert new sections. ``skip`` lists the exceptions.
        """
        if number in self.skip:
            return False
        if not self.ranges:
            return True
        match = _LEADING_NUMBER.match(number)
        if match is None:
            return False
        value = int(match.group())
        return any(low <= value <= high for low, high in self.ranges)


ACTS: tuple[ActSpec, ...] = (
    ActSpec("ukpga/2006/35", "section", "whole Act body (fraud offences)"),
    ActSpec("ukpga/2015/4", "section", "whole Act body (fair presentation, fraudulent claims)"),
    ActSpec(
        "ukpga/2012/6", "section", "whole Act body (consumer disclosure and misrepresentation)"
    ),
    ActSpec("ukpga/2018/29", "section", "Part 1, whiplash tariff (ss.1 to 9)", ((1, 9),)),
    ActSpec(
        "uksi/2021/642",
        "regulation",
        "whole instrument, original 2021 tariff amounts (reg.2), uplift (reg.3), "
        "medical evidence (reg.4); later uplifts are not included",
        title_override="Whiplash Injury Regulations 2021 (as made)",
        as_made=True,
    ),
    ActSpec("ukpga/2002/29", "section", "Part 7, money laundering (ss.327 to 340)", ((327, 340),)),
    ActSpec(
        "uksi/2017/692",
        "regulation",
        "main body, schedules excluded",
        title_override="Money Laundering Regulations 2017",
    ),
    ActSpec(
        "ukpga/2023/56",
        "section",
        "Part 5 failure to prevent fraud (ss.199 to 206); s.196 is repealed, see Crime and "
        "Policing Act 2026",
        ((196, 196), (199, 206)),
    ),
    ActSpec(
        "ukpga/2026/20",
        "section",
        "s.250 only: senior-manager attribution of offences, which replaced ECCTA s.196",
        ((250, 250),),
    ),
    ActSpec(
        "ukpga/2018/13",
        "section",
        "sanctions regulations ss.1 to 17A, extra-territorial s.21, guidance and "
        "compliance protection ss.43 to 44, meaning of funds ss.60 to 61",
        ((1, 17), (21, 21), (43, 44), (60, 61)),
    ),
    ActSpec(
        "ukpga/1988/52",
        "section",
        "Part VI compulsory insurance (ss.143 to 162)",
        ((143, 162),),
        skip=("162A",),
    ),
)
