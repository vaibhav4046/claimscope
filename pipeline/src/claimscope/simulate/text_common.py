"""Shared pieces of the text layer: the facts about one claim and the phrases built from them.

Narratives and documents are written from these facts only, so the text can never contradict
the structured columns. Postcodes never appear in full and no text carries a dash character
other than the plain hyphen.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

DAYPARTS = ((5, "night"), (12, "morning"), (18, "afternoon"), (22, "evening"))
ROAD_WORDS = {
    "Roundabout": "roundabout",
    "One way street": "one way street",
    "Dual carriageway": "dual carriageway",
    "Single carriageway": "single carriageway",
    "Slip road": "slip road",
    "One way street/Slip road": "slip road",
}
JUNCTION_WORDS = {
    "Roundabout": "at a roundabout",
    "Mini-roundabout": "at a mini roundabout",
    "T or staggered junction": "at a T junction",
    "Crossroads": "at a crossroads",
    "Slip road": "on a slip road",
    "More than 4 arms (not roundabout)": "at a busy multi-road junction",
    "Private drive or entrance": "by a private entrance",
    "Other junction": "at a junction",
}
WEATHER_WORDS = {
    "Raining no high winds": "in the rain",
    "Raining + high winds": "in wind and rain",
    "Snowing no high winds": "in the snow",
    "Snowing + high winds": "in a snowstorm",
    "Fine + high winds": "in strong wind",
    "Fog or mist": "in fog",
}
DARK_PREFIX = "Darkness"
MONTHS = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


@dataclass(frozen=True, slots=True)
class Facts:
    """Everything the text of one claim may mention."""

    claim_id: str
    claim_type: int
    typology: int
    trap: int
    odd_traits: int
    ring: int
    loss_date: date
    reported_date: date
    inception_date: date
    hour: int
    amount: float
    name: str
    forename: str
    car: str
    reg: str
    declared: int
    injured: int
    attended: bool
    force: str
    road: str
    speed: int | None
    junction: str
    light: str
    weather: str
    repairer: str | None
    solicitor: str | None
    band: int
    psychological: bool


def long_date(day: date) -> str:
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def weekday_date(day: date) -> str:
    return f"{WEEKDAYS[day.weekday()]} {long_date(day)}"


def daypart(hour: int) -> str:
    for limit, label in DAYPARTS:
        if hour < limit:
            return label
    return "night"


def where_phrase(facts: Facts) -> str:
    """Where it happened, from the junction, road type and limit of the matched context."""
    place = JUNCTION_WORDS.get(facts.junction)
    road = ROAD_WORDS.get(facts.road, "road")
    speed = f"{facts.speed} mph " if facts.speed else ""
    if place is None:
        return f"on a {speed}{road}"
    return f"{place} on a {speed}{road}"


def conditions_phrase(facts: Facts) -> str:
    parts = [WEATHER_WORDS.get(facts.weather, "")]
    if facts.light.startswith(DARK_PREFIX):
        parts.append("in the dark")
    joined = " and ".join(part for part in parts if part)
    return f" {joined}" if joined else ""


def injured_phrase(facts: Facts) -> str:
    if facts.declared <= 1:
        return "I was alone in the car."
    if facts.injured > facts.declared:
        return f"{facts.injured} people are claiming for injuries from this accident."
    if facts.injured <= 1:
        return f"There were {facts.declared} of us in the car but only I was hurt."
    return f"{facts.injured} of the {facts.declared} people in the car were hurt."


def phrases(facts: Facts, minute: int, pick: int) -> dict[str, str]:
    """Every placeholder a template may use. ``pick`` varies small details between claims."""
    when = weekday_date(facts.loss_date)
    police = "The police attended the scene." if facts.attended else "The police were not called."
    return {
        "when": when,
        "time": f"at about {facts.hour:02d}:{minute:02d}",
        "daypart": daypart(facts.hour),
        "where": where_phrase(facts),
        "conditions": conditions_phrase(facts),
        "car": f"my {facts.car}",
        "reg": facts.reg,
        "injured": injured_phrase(facts),
        "police": police,
        "gp_days": str(1 + pick % 6),
        "inception_gap": str((facts.loss_date - facts.inception_date).days),
        "report_gap": str((facts.reported_date - facts.loss_date).days),
        "forename": facts.forename,
    }


def force_label(force: str) -> str:
    """The force as a body name, for example Thames Valley Police."""
    return force if "Police" in force else f"{force} Police"


def plural_months(months: int) -> str:
    return f"{months} month" if months == 1 else f"{months} months"


def pence(amount: float) -> int:
    return round(amount * 100)


def money(pennies: int) -> str:
    return f"£{pennies // 100:,}.{pennies % 100:02d}"
