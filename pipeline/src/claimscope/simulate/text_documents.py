"""Supporting documents for each claim: repair estimates, medical reports, police reference
letters and correspondence.

Estimates carry line items that sum exactly to the claimed amount including 20 percent VAT.
Medical reports state a prognosis in months: honest claims fall inside their tariff band, claims
that game the tariff sit exactly on the band's upper edge. Ring members share slot picks, so
their documents repeat wording and signatories.
"""

from __future__ import annotations

import json
from datetime import timedelta

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.plan import INJURY, OWN_DAMAGE, WINDSCREEN
from claimscope.simulate.surnames import SURNAMES
from claimscope.simulate.tariff import TARIFF_BANDS
from claimscope.simulate.text_common import (
    Facts,
    force_label,
    long_date,
    money,
    pence,
    plural_months,
    where_phrase,
)

Picks = NDArray[np.int64]
Document = dict[str, str]
KINDS = ("repair_estimate", "medical_report", "police_reference", "correspondence")
TARIFF_GAMING = prm.TYPOLOGIES.index(prm.TARIFF_GAMING)
INFLATED = prm.TYPOLOGIES.index("inflated_repair")
VAT_DIVISOR = 1.2
LABOUR_CAP = 0.40
REPAIR_WORDS = ("Labour", "Bodywork labour", "Workshop labour")
LETTER_OPENINGS = (
    "We act for the above named in connection with a road traffic accident on {date} {where}.",
    "This firm is instructed by the above named following an accident on {date} {where}.",
    "Our client was involved in a collision on {date} {where} and has instructed us to act.",
)
LETTER_BODIES = (
    "Our client sustained soft tissue injuries and has had treatment since. ",
    "Our client has neck and back symptoms that have needed ongoing treatment. ",
    "Our client reports pain and restricted movement since the collision. ",
)
SURNAME_COUNT = len(SURNAMES)


def _pick(picks: Picks, slot: int, size: int, shift: int = 0) -> int:
    return (int(picks[slot]) >> shift) % size


def _surname(picks: Picks, slot: int) -> str:
    return SURNAMES[_pick(picks, slot, SURNAME_COUNT)]


def estimate_figures(
    total: int, share_extra: float, picks: Picks
) -> tuple[list[tuple[str, int]], int]:
    """Labour, paint, optional extra work and parts in pence, summing to the net amount.
    Returns the line items and the net total."""
    net = round(total / VAT_DIVISOR)
    rate = 5500 + 100 * _pick(picks, 1, 41)
    hours = max(1.0, round(net * 0.36 / rate * 2.0) / 2.0)
    labour = min(round(hours * rate), round(net * LABOUR_CAP))
    paint = round(net * (0.10 + 0.01 * _pick(picks, 2, 6)))
    extra = round(net * share_extra)
    parts = net - labour - paint - extra
    word = REPAIR_WORDS[_pick(picks, 3, len(REPAIR_WORDS))]
    lines = [(f"{word} ({hours:.1f} h at {money(rate)})", labour), ("Parts", parts)]
    lines.append(("Paint and materials", paint))
    if extra:
        lines.append(("Additional work found on strip down", extra))
    return lines, net


def _estimate_text(facts: Facts, picks: Picks, lines: list[tuple[str, int]], net: int) -> str:
    total = pence(facts.amount)
    day = facts.loss_date + timedelta(days=1 + _pick(picks, 5, 9))
    head = facts.repairer or "Mobile repair service"
    out = [
        head,
        f"Estimate EST-{10000 + _pick(picks, 5, 89999, 8)}, dated {long_date(day)}",
        f"Vehicle: {facts.car}, registration {facts.reg}",
    ]
    out.extend(f"{label}: {money(value)}" for label, value in lines)
    out.append(f"Net total: {money(net)}")
    out.append(f"VAT at 20 percent: {money(total - net)}")
    out.append(f"Total payable: {money(total)}")
    return "\n".join(out)


def repair_estimate(facts: Facts, picks: Picks) -> str:
    """Body repair estimate. Inflated repairs carry a large extra work line."""
    share = 0.25 + 0.01 * _pick(picks, 4, 16) if facts.typology == INFLATED else 0.0
    lines, net = estimate_figures(pence(facts.amount), share, picks)
    return _estimate_text(facts, picks, lines, net)


def glass_estimate(facts: Facts, picks: Picks) -> str:
    total = pence(facts.amount)
    net = round(total / VAT_DIVISOR)
    glass = round(net * 0.62)
    fitting = round(net * 0.2)
    lines = [
        ("Laminated windscreen glass", glass),
        ("Fitting and sealant", fitting),
        ("Camera recalibration and disposal", net - glass - fitting),
    ]
    return _estimate_text(facts, picks, lines, net)


def prognosis_months(facts: Facts, picks: Picks) -> int | None:
    """Months of symptoms stated in the report, or None outside the whiplash tariff."""
    if facts.band < 0:
        return None
    upper = TARIFF_BANDS[facts.band].upper_months
    lower = TARIFF_BANDS[facts.band - 1].upper_months if facts.band else 0
    if facts.typology == TARIFF_GAMING:
        return upper
    return lower + 1 + _pick(picks, 5, upper - lower)


def medical_report(facts: Facts, picks: Picks) -> str:
    months = prognosis_months(facts, picks)
    seen = facts.loss_date + timedelta(days=4 + _pick(picks, 6, 30))
    injury = "Soft tissue injury to the neck and upper back"
    if facts.psychological:
        injury += ", with minor psychological injury (travel anxiety)"
    outlook = (
        f"Symptoms are expected to resolve within {plural_months(months)} of the accident."
        if months
        else "Recovery is expected to take more than 24 months and specialist care continues."
    )
    return "\n".join(
        [
            f"Medical report summary for {facts.name}",
            f"Examined on {long_date(seen)}. Accident date {long_date(facts.loss_date)}.",
            f"Diagnosis: {injury}.",
            f"Prognosis: {outlook}",
            f"Persons injured in the accident per history given: {facts.injured}.",
            f"Report author: Dr {_surname(picks, 3)}, medical expert.",
        ]
    )


def police_letter(facts: Facts, picks: Picks) -> str:
    reference = f"PR{facts.loss_date.year}-{100000 + _pick(picks, 5, 899999, 8)}"
    return "\n".join(
        [
            f"{force_label(facts.force)}, road policing unit",
            f"Incident reference {reference}",
            f"An officer attended a road traffic collision {where_phrase(facts)} on "
            f"{long_date(facts.loss_date)} at about {facts.hour:02d}:00.",
            f"Details were recorded and the reference was issued to {facts.name}.",
        ]
    )


def solicitor_letter(facts: Facts, picks: Picks) -> str:
    months = prognosis_months(facts, picks)
    basis = (
        f"We value general damages at {money(pence(facts.amount))} on the basis of a prognosis "
        f"of {plural_months(months)}."
        if months
        else f"We value the claim at {money(pence(facts.amount))}."
    )
    opening = LETTER_OPENINGS[_pick(picks, 0, len(LETTER_OPENINGS))]
    body = LETTER_BODIES[_pick(picks, 2, len(LETTER_BODIES))]
    return "\n".join(
        [
            facts.solicitor or "",
            f"Our client: {facts.name}",
            opening.format(date=long_date(facts.loss_date), where=where_phrase(facts)),
            body + basis,
            "Please treat this as a letter of claim and acknowledge within the protocol period.",
        ]
    )


def valuation_letter(facts: Facts, picks: Picks) -> str:
    return "\n".join(
        [
            "Vehicle valuation and settlement letter",
            f"Vehicle: {facts.car}, registration {facts.reg}",
            f"The vehicle was reported stolen on {long_date(facts.loss_date)}.",
            f"Market value claimed: {money(pence(facts.amount))}.",
        ]
    )


def acknowledgement(facts: Facts, picks: Picks) -> str:
    return "\n".join(
        [
            f"Dear {facts.forename},",
            f"Thank you for reporting your claim, reference {facts.claim_id}, "
            f"received on {long_date(facts.reported_date)}.",
            "A handler will review it and contact you if more information is needed.",
        ]
    )


def _document(facts: Facts, number: int, kind: str, title: str, text: str) -> Document:
    return {"id": f"{facts.claim_id}-D{number}", "kind": kind, "title": title, "text": text}


def collect(facts: Facts, picks: Picks) -> list[tuple[str, str, str]]:
    """Kind, title and text of every document this claim has before any go missing."""
    found: list[tuple[str, str, str]] = []
    kind = facts.claim_type
    if kind == OWN_DAMAGE:
        found.append((KINDS[0], "Repair estimate", repair_estimate(facts, picks)))
    elif kind == WINDSCREEN:
        found.append((KINDS[0], "Glass replacement invoice", glass_estimate(facts, picks)))
    elif kind == INJURY:
        found.append((KINDS[1], "Medical report summary", medical_report(facts, picks)))
        if facts.solicitor:
            found.append((KINDS[3], "Letter of claim", solicitor_letter(facts, picks)))
    else:
        found.append((KINDS[3], "Valuation letter", valuation_letter(facts, picks)))
    if facts.attended:
        found.append((KINDS[2], "Police reference letter", police_letter(facts, picks)))
    if _pick(picks, 7, 100) < 30:
        found.append((KINDS[3], "Acknowledgement", acknowledgement(facts, picks)))
    return found


def documents(facts: Facts, picks: Picks, drop_probability: float) -> list[Document]:
    """The claim's documents, each dropped with ``drop_probability`` (sparse files)."""
    kept: list[Document] = []
    for index, (kind, title, text) in enumerate(collect(facts, picks)):
        gone = (int(picks[(index + 4) % len(picks)]) >> 8) % 1000 < drop_probability * 1000
        if not gone:
            kept.append(_document(facts, len(kept) + 1, kind, title, text))
    return kept


def to_json(docs: list[Document]) -> str:
    return json.dumps(docs, ensure_ascii=False, separators=(",", ":"))
