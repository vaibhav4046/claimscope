"""Whiplash tariff of the Whiplash Injury Regulations 2021 (Civil Liability Act 2018).

The bands and amounts are those of regulation 2(1) of SI 2021/642. Amounts are general damages
in GBP by duration of injury, without and with a minor psychological injury. They apply to
accidents on or after 31 May 2021 and before the 2025 uplift, which covers every loss date the
simulator produces.
"""

from __future__ import annotations

from typing import Final, NamedTuple


class TariffBand(NamedTuple):
    upper_months: int
    whiplash: int
    whiplash_with_psychological: int


TARIFF_BANDS: Final = (
    TariffBand(3, 240, 260),
    TariffBand(6, 495, 520),
    TariffBand(9, 840, 895),
    TariffBand(12, 1320, 1390),
    TariffBand(15, 2040, 2125),
    TariffBand(18, 3005, 3100),
    TariffBand(24, 4215, 4345),
)


def tariff_amount(band: int, with_psychological: bool) -> int:
    """Tariff amount for a band index 0 to 6."""
    entry = TARIFF_BANDS[band]
    return entry.whiplash_with_psychological if with_psychological else entry.whiplash
