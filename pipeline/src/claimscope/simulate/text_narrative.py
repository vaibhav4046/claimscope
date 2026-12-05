"""Free-text claim narratives, assembled from slot templates.

A narrative is five slots (opening, event, aftermath, detail, closing) plus an optional cue
sentence. Honest claims pick every slot independently. Ring members share the slot picks of
their ring, so their narratives are near duplicates that differ only in dates, vehicles and the
closing line. Fraud claims carry a typology cue with high probability, honest claims rarely.
"""

from __future__ import annotations

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.plan import (
    INJURY,
    ODD_LATE_REPORT,
    ODD_NEW_POLICY,
    OWN_DAMAGE,
    THEFT,
    WINDSCREEN,
    IntArray,
)
from claimscope.simulate.text_common import Facts, phrases

SLOTS = 6
CLOSING = 5
CUE_SLOT = 4
FAMILY_SLOTS = 4

OPENINGS = {
    OWN_DAMAGE: (
        "On {when} {time} I was driving {car} {where}{conditions} when the incident happened.",
        "I was out in {car} on the {daypart} of {when}, {where}{conditions} {time}.",
        "This took place on {when}. I was in {car} {where}{conditions}, {time}.",
        "I was travelling {where}{conditions} in {car} {time} on {when}.",
        "On the {daypart} of {when} I was driving {car} {where}{conditions}.",
        "I am reporting a collision from {when}. It happened {where}{conditions} {time}.",
    ),
    INJURY: (
        "On {when} {time} I was in {car} {where}{conditions} when we were involved in a collision.",
        "I was a driver {where}{conditions} on the {daypart} of {when}, {time}.",
        "The accident was on {when} {time}. I was travelling {where}{conditions}.",
        "I am claiming for injuries from a collision {where}{conditions} on {when}.",
        "On the {daypart} of {when} I was in {car} {where}{conditions} {time}.",
        "I was driving {where}{conditions} {time} on {when} when the collision happened.",
    ),
    THEFT: (
        "I parked {car}, registration {reg}, for the night and locked it.",
        "{car} was left on the street outside my home on the evening before {when}.",
        "I last saw {car} the night before {when}, parked and locked.",
        "My car, registration {reg}, was parked overnight in a car park near my home.",
        "I left {car} parked up as usual on the evening before {when}.",
        "On {when} I discovered that {car} had been taken.",
    ),
    WINDSCREEN: (
        "On {when} {time} I was driving {car} {where}{conditions} when a stone hit the windscreen.",
        "I was travelling {where}{conditions} on {when} {time} in {car}.",
        "A stone was thrown up {where}{conditions} on {when} while I was driving {car}.",
        "On the {daypart} of {when} a lorry ahead of me threw up grit {where}.",
        "I was driving {car} {where} {time} on {when} when the screen was struck.",
        "While I was driving {where}{conditions} on {when} the windscreen was damaged.",
    ),
}
EVENTS = {
    OWN_DAMAGE: (
        "A car pulled out of a side road without giving way and I could not stop in time.",
        "The vehicle in front braked hard and I was unable to avoid the back of it.",
        "Another driver changed lanes without signalling and struck the side of my car.",
        "I was stationary in traffic when a vehicle ran into me from behind.",
        "A van reversed out of a driveway into the front of my car.",
        "A driver coming the other way drifted over the white line and hit my door and mirror.",
        "I was pulling away when a car following too closely ran into me.",
        "Another car came round the bend on my side of the road and we collided.",
    ),
    INJURY: (
        "I was stopped in a queue when a car ran into the back of mine.",
        "A driver pulled out in front of me and I could not avoid the impact.",
        "Another car changed lanes into mine and the two cars hit each other.",
        "The car ahead stopped suddenly and my car was hit from behind as I braked.",
        "A vehicle came out of a side turning and struck the side of my car.",
        "The other driver did not see me and drove into the front of my car.",
        "I was waiting to turn when another car hit mine from behind.",
        "A car came across the junction on a red light and hit mine.",
    ),
    THEFT: (
        "When I came out {time} the space was empty and there was glass on the ground.",
        "I went out to it in the morning and it had gone.",
        "I noticed it was missing when I came back {time}.",
        "The car was not where I had left it and nobody nearby had seen anything.",
        "I came out {time} to find only some broken glass where the car had been.",
        "A neighbour told me they had heard an engine start in the night.",
    ),
    WINDSCREEN: (
        "It left a chip that spread across the screen within a few hours.",
        "There was a loud crack and a star shaped chip appeared in my line of sight.",
        "The chip grew into a long crack overnight so I could not drive safely.",
        "The crack ran across the driver's side and the car failed the glass check.",
        "The damage is directly in front of the driver and could not be repaired.",
        "A small chip became a crack as soon as the heater was turned on.",
    ),
}
AFTERMATHS = {
    OWN_DAMAGE: (
        "We swapped names and insurance details and I took photographs of both cars.",
        "The other driver gave me their details at the scene and I took photographs.",
        "{police} I took photographs of the damage and the road.",
        "I checked that nobody was hurt, took photographs and moved the car out of the road.",
        "The other driver apologised and we exchanged details. I told you about it the same day.",
        "A passer by stopped to help and I took their number in case a witness is needed.",
    ),
    INJURY: (
        "{police} I swapped details with the other driver.",
        "I checked that everyone was safe and took photographs. {police}",
        "The other driver gave me their details. {police}",
        "An ambulance was not needed so I went home and rested.",
        "I got out of the car shaken and sat down on the pavement for a while. {police}",
        "Other drivers stopped to help. {police}",
    ),
    THEFT: (
        "I reported the theft to the police and was given a crime reference.",
        "I rang the police straight away and they gave me a reference number.",
        "I checked nearby cameras and passed what I found to the police.",
        "I told the police and my neighbours and put a notice on the local group.",
        "The police took a statement and said they would check cameras on the road.",
    ),
    WINDSCREEN: (
        "I had the glass replaced at the nearest fitter the same week.",
        "I booked in with a glass specialist and had it replaced.",
        "The fitter replaced the screen and recalibrated the camera behind it.",
        "I arranged for a replacement as soon as I could.",
        "A mobile fitter replaced the windscreen at my home.",
    ),
}
DETAILS = {
    OWN_DAMAGE: (
        "The front end of the car is badly damaged and it is not safe to drive.",
        "There is damage to the wing and door panels but the car is still drivable.",
        "The rear bumper and boot are crushed and the lights have gone.",
        "The garage has told me the repair will take about a week.",
        "The car has been recovered to a garage while I wait for an estimate.",
        "There is damage to the side panels and one wheel is bent.",
    ),
    INJURY: (
        "I felt pain in my neck and shoulders straight away. {injured}",
        "My neck and back started to hurt that evening. {injured}",
        "I have had headaches and a stiff neck since the accident. {injured}",
        "I saw my GP {gp_days} days later and was given painkillers. {injured}",
        "I have pain in my lower back and have taken time off work. {injured}",
        "I was bruised and sore the next morning. {injured}",
    ),
    THEFT: (
        "I have both sets of keys and the logbook.",
        "Nothing was left inside the car apart from a child seat.",
        "The car had an alarm and a tracker was not fitted.",
        "I have the service history and the purchase receipt.",
        "It was fully locked and the alarm was set.",
    ),
    WINDSCREEN: (
        "I have the invoice from the fitter.",
        "The fitter kept the old glass in case you need to see it.",
        "I kept the paperwork for the replacement.",
        "The damage is shown in the photographs I took before the repair.",
        "The glass was a laminated original fit screen.",
    ),
}
CLOSINGS = (
    "I attach what I have. Please tell me what else you need.",
    "Please let me know if you need anything further from me.",
    "I would like the claim settled as soon as possible.",
    "I can provide photographs if you want to see them.",
    "Thank you for dealing with this quickly.",
)
CUES = (
    (
        "The other driver braked sharply for no reason I could see.",
        "The other car's passengers did not want to exchange insurance details and left quickly.",
        "My passengers are friends and all of us have back and neck pain.",
        "The other driver stopped dead in front of me at the junction.",
    ),
    (
        "There were more of us in the car than usual because I was giving lifts to friends.",
        "Everyone in the car is claiming for their injuries.",
        "I picked up several friends on the way and none of us saw a doctor at the scene.",
        "All of the passengers were shaken and are making claims.",
    ),
    (
        "I had only just bought the car and arranged cover.",
        "The policy started a few days ago after I changed insurer.",
        "I collected the car last week so the cover is brand new.",
        "I took out this insurance very recently.",
    ),
    (
        "The garage found more hidden damage once the car was stripped down.",
        "The repairer says extra parts are needed beyond the first estimate.",
        "The first quote has gone up after further inspection.",
        "The garage has added extra work, including recalibrating several sensors.",
    ),
    (
        "My details may show an older address because I have moved recently.",
        "I sometimes use a shortened version of my name on paperwork.",
        "The policy was set up under a different name by a family member.",
        "The account for payment belongs to a relative.",
    ),
    (
        "I cannot remember the exact road name but it was near the junction.",
        "I do not recall exactly where it happened but the police came out.",
        "The police attended but I did not get the officer's name.",
        "I was shaken up and cannot give the exact spot but it was a busy junction.",
    ),
    (
        "My doctor expects the symptoms to last until the end of the next period.",
        "The pain is still there and I expect it to take close to a year to settle.",
        "I am having physiotherapy and the recovery looks long.",
        "I have been told my neck will take many months to heal.",
    ),
)
# CUES[i] is the cue family of typology i (the order of params.TYPOLOGIES).
HONEST_CUE_FAMILIES = {
    OWN_DAMAGE: (0, 2, 3, 4, 5),
    INJURY: (0, 1, 2, 4, 5, 6),
    THEFT: (2, 4),
    WINDSCREEN: (2, 4),
}
HONEST_CUE_PROB_BY_TRAP = {
    prm.TRAPS.index(name): chance for name, chance in prm.CUE_PROB_HONEST_BY_TRAP.items()
}
ODD_SENTENCES = {
    ODD_NEW_POLICY: (
        "I only took out this policy {inception_gap} days before the incident, "
        "after switching insurer."
    ),
    ODD_LATE_REPORT: (
        "I reported this {report_gap} days after it happened because I was abroad "
        "and then in hospital."
    ),
}


def draw_picks(
    rng: np.random.Generator, ring: IntArray, ring_count: int, size: int
) -> NDArray[np.int64]:
    """Slot picks per claim. Ring members take their ring's picks for every slot but the last."""
    picks = rng.integers(0, 2**31 - 1, size=(size, SLOTS + 2), dtype=np.int64)
    ring_picks = rng.integers(0, 2**31 - 1, size=(ring_count, SLOTS + 2), dtype=np.int64)
    members = np.flatnonzero(ring >= 0)
    picks[members, :CLOSING] = ring_picks[ring[members], :CLOSING]
    picks[members, SLOTS:] = ring_picks[ring[members], SLOTS:]
    return picks


def share_household_wording(
    rng: np.random.Generator, picks: NDArray[np.int64], household: IntArray
) -> NDArray[np.int64]:
    """Members of some honest households describe their events in the same words: the opening,
    event, aftermath and detail picks are shared, the cue and the closing are not. Similar
    wording therefore also occurs between innocent relatives, away from any fraud ring."""
    if not (household >= 0).any():
        return picks.copy()
    count = int(household.max()) + 1
    family = rng.integers(0, 2**31 - 1, size=(count, FAMILY_SLOTS), dtype=np.int64)
    shares = rng.random(count) < prm.HOUSEHOLD_SHARED_WORDING_PROB
    members = np.flatnonzero((household >= 0) & shares[np.maximum(household, 0)])
    out = picks.copy()
    out[members, :FAMILY_SLOTS] = family[household[members]]
    return out


def cue_probability(facts: Facts) -> float:
    """How likely the claim is to carry a cue sentence."""
    if facts.typology >= 0:
        return prm.CUE_PROB_FRAUD
    return HONEST_CUE_PROB_BY_TRAP.get(facts.trap, prm.CUE_PROB_HONEST)


def choose_cue(facts: Facts, picks: NDArray[np.int64]) -> str | None:
    """A cue for some fraud claims (their typology's), and for some honest claims (a family that
    fits the claim type, so a theft claim never mentions neck pain)."""
    gate = (int(picks[SLOTS]) % 1000) / 1000.0
    if gate >= cue_probability(facts):
        return None
    if facts.typology >= 0:
        family = CUES[facts.typology]
    else:
        eligible = HONEST_CUE_FAMILIES[facts.claim_type]
        family = CUES[eligible[int(picks[SLOTS + 1]) % len(eligible)]]
    return family[int(picks[CUE_SLOT]) % len(family)]


def _capitalise(sentence: str) -> str:
    return sentence[:1].upper() + sentence[1:]


def odd_sentences(facts: Facts) -> list[str]:
    return [text for bit, text in ODD_SENTENCES.items() if facts.odd_traits & bit]


def narrative(facts: Facts, picks: NDArray[np.int64], short: bool) -> str:
    """One claim narrative. ``short`` drops the detail and closing slots (sparse files)."""
    kind = facts.claim_type
    lookup = phrases(facts, int(picks[0]) % 60, int(picks[3]))
    choices = (OPENINGS[kind], EVENTS[kind], AFTERMATHS[kind], DETAILS[kind])
    sentences = [group[int(picks[slot]) % len(group)] for slot, group in enumerate(choices)]
    cue = choose_cue(facts, picks)
    if cue:
        sentences.insert(2, cue)
    sentences.extend(odd_sentences(facts))
    if short:
        sentences = sentences[:3]
    else:
        sentences.append(CLOSINGS[int(picks[CLOSING]) % len(CLOSINGS)])
    return " ".join(_capitalise(sentence.format_map(lookup)) for sentence in sentences)
