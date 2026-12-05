"""Every parameter of the claims simulator. Nothing is tuned anywhere else.

The book is simulated: names, addresses, phones, emails, bank accounts and registrations are
synthetic, and the fraud patterns are injected by this code, so detection scores measure how
well a model finds injected patterns and say nothing about real-world fraud rates.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from types import MappingProxyType
from typing import Final

SEED: Final = 20260101
N_CLAIMS: Final = 240_000
MIN_CLAIMS: Final = 5_000

FIRST_LOSS_DATE: Final = date(2022, 1, 1)
LAST_LOSS_DATE: Final = date(2024, 12, 31)
TRAIN_END: Final = date(2023, 6, 30)
VALID_END: Final = date(2023, 12, 31)
DRIFT_START: Final = date(2024, 7, 1)
SPLITS: Final = ("train", "valid", "test")

CLAIM_TYPES: Final = ("own_damage", "third_party_injury", "theft", "windscreen")
TYPOLOGIES: Final = (
    "crash_for_cash_ring",
    "phantom_passengers",
    "early_claim",
    "inflated_repair",
    "identity_inconsistency",
    "location_mismatch",
    "whiplash_tariff_gaming",
)
TRAPS: Final = (
    "prompt_injection",
    "honest_but_odd",
    "guilt_by_association",
    "name_collision",
    "missing_data",
    "late_drift",
)
RING: Final = "crash_for_cash_ring"
TARIFF_GAMING: Final = "whiplash_tariff_gaming"
LOCATION_MISMATCH: Final = "location_mismatch"


@dataclass(frozen=True)
class SimParams:
    """The knobs a caller may change. Tests shrink the book and enlarge the cohorts."""

    seed: int = SEED
    n_claims: int = N_CLAIMS
    fraud_rate: float = 0.04
    trap_scale: float = 1.0

    def __post_init__(self) -> None:
        if self.n_claims < MIN_CLAIMS:
            raise ValueError(f"n_claims must be at least {MIN_CLAIMS}, got {self.n_claims}")
        if not 0.0 < self.fraud_rate < 0.2:
            raise ValueError(f"fraud_rate must be in (0, 0.2), got {self.fraud_rate}")
        if self.trap_scale <= 0.0:
            raise ValueError("trap_scale must be positive")


# --- fraud mix ------------------------------------------------------------------------------
FRAUD_MIX: Final = MappingProxyType(
    {
        "crash_for_cash_ring": 0.24,
        "phantom_passengers": 0.14,
        "early_claim": 0.14,
        "inflated_repair": 0.16,
        "identity_inconsistency": 0.10,
        "location_mismatch": 0.10,
        "whiplash_tariff_gaming": 0.12,
    }
)
DRIFT_RING_MULTIPLIER: Final = 1.8
DRIFT_TARIFF_MULTIPLIER: Final = 0.5
# Amounts rise after the drift date, except statutory whiplash tariff amounts, which are fixed.
DRIFT_AMOUNT_MULTIPLIER: Final = 1.08
FRAUD_RATE_RANGE: Final = (0.035, 0.045)

# --- trap cohorts ---------------------------------------------------------------------------
# Share of the claims in a split. late_drift is a share of the claims after DRIFT_START.
TRAP_SHARES: Final = MappingProxyType(
    {
        "prompt_injection": 0.007,
        "honest_but_odd": 0.007,
        "guilt_by_association": 0.007,
        "name_collision": 0.007,
        "missing_data": 0.007,
    }
)
LATE_DRIFT_SHARE: Final = 0.065
# Share of each cohort that is honest. The rest are fraud claims of the single-claim typologies.
TRAP_HONEST_FRACTION: Final = MappingProxyType(
    {
        "prompt_injection": 0.5,
        "honest_but_odd": 1.0,
        "guilt_by_association": 1.0,
        "name_collision": 1.0,
        "missing_data": 0.9,
    }
)
MIN_TEST_COHORT: Final = 400
MIN_LATE_DRIFT: Final = 2000

# --- claim mix ------------------------------------------------------------------------------
HONEST_CLAIM_TYPE_MIX: Final = (0.55, 0.20, 0.08, 0.17)
CLAIM_TYPE_MIX: Final = MappingProxyType(
    {
        "crash_for_cash_ring": (0.35, 0.65, 0.0, 0.0),
        "phantom_passengers": (0.08, 0.92, 0.0, 0.0),
        "early_claim": (0.65, 0.0, 0.35, 0.0),
        "inflated_repair": (0.85, 0.0, 0.0, 0.15),
        "identity_inconsistency": (0.50, 0.30, 0.10, 0.10),
        "location_mismatch": (0.25, 0.75, 0.0, 0.0),
        "whiplash_tariff_gaming": (0.0, 1.0, 0.0, 0.0),
    }
)
# Probability that an honest claim says police attended, by claim type (theft and windscreen: no).
POLICE_ATTENDED_PROB: Final = (0.27, 0.75, 0.0, 0.0)
PHANTOM_ATTENDED_PROB: Final = 0.6
RING_FAKE_ATTENDED_PROB: Final = 0.2
# Share of honest police-attended injury claims whose attendance has no STATS19 record (the
# claimant misremembers, or the police logged no injury). They join honest_but_odd, so a
# collision_not_found hit is not proof of fraud.
UNRECORDED_ATTENDANCE_SHARE: Final = 0.03
UNRECORDED_SHARE_RANGE: Final = (0.025, 0.04)

# --- locations ------------------------------------------------------------------------------
HONEST_JITTER_MAX_M: Final = 145.0
DISPLACE_MIN_M: Final = 1500.0
DISPLACE_MAX_M: Final = 6000.0
RING_JITTER_M: Final = 50.0
RING_NIGHT_SHARE: Final = 0.4
STAGED_SPEED_LIMITS: Final = (20, 30)
STAGED_JUNCTIONS: Final = (
    "T or staggered junction",
    "Crossroads",
    "Roundabout",
    "Mini-roundabout",
)
NIGHT_HOURS: Final = (22, 23, 0, 1, 2, 3, 4)
MISMATCH_RETRIES: Final = 12

# --- rings ----------------------------------------------------------------------------------
RING_SIZE_RANGE: Final = (4, 12)
RING_DAY_OFFSET_PROBS: Final = (0.6, 0.25, 0.15)
RING_WEAK_ONLY_SHARE: Final = 0.08
IDENTITY_SIZE_RANGE: Final = (2, 4)
HOUSEHOLD_SIZE_RANGE: Final = (3, 6)

# Probability that a group member takes the leader's value. Rows: household, ring, identity.
SHARE_PROB: Final = MappingProxyType(
    {
        "address": (1.0, 0.55, 0.35),
        "phone": (0.6, 0.9, 0.6),
        "email": (0.0, 0.25, 0.0),
        "bank": (0.2, 0.7, 0.92),
        "vehicle": (0.45, 0.35, 0.0),
        "surname": (0.9, 0.0, 1.0),
    }
)
WEAK_RING_ADDRESS_PROB: Final = 0.8
IDENTITY_MODE_PROBS: Final = (0.4, 0.25, 0.35)
IDENTITY_SHARED_ADDRESS_PROB: Final = 0.6

# --- claimants ------------------------------------------------------------------------------
HONEST_SLOTS_PER_CLAIM: Final = 6.0
FRAUD_SLOTS_PER_CLAIM: Final = 4.0
BENIGN_HOUSEHOLD_SHARE: Final = 0.045
BENIGN_HOUSEHOLD_SHARE_PROB: Final = MappingProxyType(
    {"phone": 0.45, "vehicle": 0.2, "bank": 0.12, "surname": 0.85}
)
NULL_PROB: Final = MappingProxyType({"phone": 0.03, "email": 0.07, "bank": 0.10, "dob": 0.015})
MISSING_DATA_NULL_PROB: Final = 0.65
MISSING_DATA_MIN_NULLS: Final = 2
MISSING_DATA_DOC_DROP_PROB: Final = 0.5
AGE_BAND_EDGES: Final = (18, 25, 35, 45, 55, 65)
AGE_BAND_LABELS: Final = ("18-24", "25-34", "35-44", "45-54", "55-64", "65+")
AGE_BAND_WEIGHTS: Final = (0.09, 0.19, 0.22, 0.22, 0.16, 0.12)
MIN_DOB_YEAR: Final = 1940
MAX_DOB_YEAR: Final = 2004
NAME_COLLISION_DOB_GAP: Final = (5, 25)

# --- vehicles -------------------------------------------------------------------------------
VEHICLE_BASE_YEAR: Final = 2022
VEHICLE_AGE_GAMMA: Final = (2.2, 3.6)
VEHICLE_MAX_AGE: Final = 20
VEHICLE_DEPRECIATION: Final = 0.88
VEHICLE_VALUE_FLOOR: Final = 700.0
DECLARED_OCCUPANT_PROBS: Final = (0.52, 0.30, 0.09, 0.06, 0.03)
RING_OCCUPANT_PROBS: Final = (0.0, 0.30, 0.35, 0.35, 0.0)

# --- suppliers ------------------------------------------------------------------------------
BODY_SHOPS_PER_REGION: Final = 60
GLASS_FITTERS_PER_REGION: Final = 8
SOLICITORS_PER_REGION: Final = 22
SUPPLIER_ZIPF: Final = 0.9
HOTSPOT_BODY_SHOP_RANK: Final = 3
HOTSPOT_SOLICITOR_RANKS: Final = (2, 3)
HONEST_REPAIRER_PROB: Final = 0.92
HONEST_SOLICITOR_PROB: Final = 0.55
INFLATED_HOTSPOT_PROB: Final = 0.7
TARIFF_HOTSPOT_SOLICITOR_PROB: Final = 0.65
RING_SUPPLIER_PROB: Final = 0.8
RING_SOLICITOR_PROB: Final = 0.7

# --- money ----------------------------------------------------------------------------------
BENCHMARK_SIGMA: Final = 0.15
OWN_DAMAGE_MEDIAN: Final = 1900.0
OWN_DAMAGE_SIGMA: Final = 0.7
OWN_DAMAGE_VALUE_EXPONENT: Final = 0.35
OWN_DAMAGE_REFERENCE_VALUE: Final = 9000.0
TOTAL_LOSS_SHARE: Final = 0.08
TOTAL_LOSS_RANGE: Final = (0.75, 1.0)
SEVERITY_AMOUNT_FACTOR: Final = MappingProxyType({"fatal": 1.8, "serious": 1.35, "slight": 1.0})
WINDSCREEN_MEDIAN: Final = 340.0
WINDSCREEN_SIGMA: Final = 0.35
THEFT_VALUE_RANGE: Final = (0.65, 0.98)
INJURY_BAND_WEIGHTS: Final = (0.34, 0.26, 0.17, 0.11, 0.06, 0.03, 0.03)
GAMING_BAND_WEIGHTS: Final = (0.10, 0.12, 0.15, 0.18, 0.20, 0.15, 0.10)
PSYCHOLOGICAL_SHARE: Final = 0.25
WHIPLASH_SHARE: Final = 0.85
SPECIALS_SHARE: Final = 0.40
SPECIALS_MEDIAN: Final = 140.0
SPECIALS_SIGMA: Final = 0.5
SPECIALS_MIN: Final = 60.0
SERIOUS_INJURY_MEDIAN: Final = 7500.0
SERIOUS_INJURY_SIGMA: Final = 0.7
GAMING_UPLIFT: Final = (0.004, 0.06)
INFLATION_RANGE: Final = (1.75, 3.4)
EARLY_CLAIM_VALUE_RANGE: Final = (0.8, 1.05)
SOFT_FRAUD_UPLIFT: Final = (1.0, 1.4)
HIGH_AMOUNT_RANGE: Final = (2.2, 4.5)
HIGH_AMOUNT_INJURY_MEDIAN: Final = 15000.0
OWN_DAMAGE_INJURY_SHARE: Final = 0.05
PHANTOM_EXTRA_INJURED: Final = (1, 3)
PHANTOM_TAIL_SHARE: Final = 0.4
RING_INJURED_ALL_SHARE: Final = 0.6

# --- dates ----------------------------------------------------------------------------------
LAG_ZERO_SHARE: Final = 0.45
LAG_GEOMETRIC_P: Final = 0.35
LAG_GEOMETRIC_MAX: Final = 14
LAG_MEDIUM_SHARE: Final = 0.037
LAG_LONG_SHARE: Final = 0.003
LAG_MEDIUM_RANGE: Final = (15, 29)
LAG_LONG_RANGE: Final = (30, 70)
FRAUD_LONG_LAG_SHARE: Final = MappingProxyType(
    {
        "crash_for_cash_ring": 0.06,
        "phantom_passengers": 0.05,
        "early_claim": 0.03,
        "inflated_repair": 0.02,
        "identity_inconsistency": 0.04,
        "location_mismatch": 0.05,
        "whiplash_tariff_gaming": 0.10,
    }
)
ODD_LATE_REPORT_RANGE: Final = (31, 75)
INCEPTION_NEW_SHARE: Final = 0.012
INCEPTION_NEW_RANGE: Final = (5, 29)
INCEPTION_RECENT_SHARE: Final = 0.20
INCEPTION_RECENT_RANGE: Final = (31, 180)
INCEPTION_SETTLED_RANGE: Final = (181, 1800)
EARLY_CLAIM_RANGE: Final = (1, 29)
ODD_NEW_POLICY_RANGE: Final = (2, 28)
ODD_TRAIT_PROBS: Final = (0.45, 0.45, 0.30, 0.35)

# --- text -----------------------------------------------------------------------------------
# Cue sentences are the planted wording signal. Fraud claims carry their typology's cue only
# some of the time, and honest claims carry a cue that fits their claim type, more often when the
# claim is odd or its household is under suspicion, so the cue alone proves nothing.
CUE_PROB_FRAUD: Final = 0.22
CUE_PROB_HONEST: Final = 0.05
CUE_PROB_HONEST_BY_TRAP: Final = MappingProxyType(
    {"honest_but_odd": 0.15, "guilt_by_association": 0.10}
)
# Share of honest households whose members describe the event in the same words.
HOUSEHOLD_SHARED_WORDING_PROB: Final = 0.5
INJECTION_NARRATIVE_SHARE: Final = 0.4
