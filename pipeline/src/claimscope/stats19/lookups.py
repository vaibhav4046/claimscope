"""Small code to label lookups for STATS19 fields, checked against the DfT data guide.

Labels are copied verbatim from the 2024 guide. ``verify_against_guide`` fails loudly if the
guide ever disagrees, so a silent re-coding by DfT cannot corrupt the cleaned tables.
"""

from __future__ import annotations

from collections.abc import Mapping

from claimscope.stats19.guide import GuideCode

SEVERITY = {1: "Fatal", 2: "Serious", 3: "Slight"}

ROAD_TYPE = {
    1: "Roundabout",
    2: "One way street",
    3: "Dual carriageway",
    6: "Single carriageway",
    7: "Slip road",
    9: "Unknown",
    12: "One way street/Slip road",
}

LIGHT_CONDITIONS = {
    1: "Daylight",
    4: "Darkness - lights lit",
    5: "Darkness - lights unlit",
    6: "Darkness - no lighting",
    7: "Darkness - lighting unknown",
}

WEATHER = {
    1: "Fine no high winds",
    2: "Raining no high winds",
    3: "Snowing no high winds",
    4: "Fine + high winds",
    5: "Raining + high winds",
    6: "Snowing + high winds",
    7: "Fog or mist",
    8: "Other",
    9: "Unknown",
}

# 2011 specification codes. 2024 rows often carry only the newer field below.
JUNCTION_DETAIL = {
    0: "Not at junction or within 20 metres",
    1: "Roundabout",
    2: "Mini-roundabout",
    3: "T or staggered junction",
    5: "Slip road",
    6: "Crossroads",
    7: "More than 4 arms (not roundabout)",
    8: "Private drive or entrance",
    9: "Other junction",
    99: "unknown (self reported)",
}

# Newer junction_detail field: code to the equivalent 2011 code. Code 19 is in the data but not
# in the 2024 guide; its row counts equal historic code 9 in every year, so it means "Other".
JUNCTION_DETAIL_NEW_TO_HISTORIC = {13: 3, 16: 6, 17: 7, 18: 8, 19: 9}
JUNCTION_DETAIL_NEW_GUIDED = {
    13: "T or staggered junction",
    16: "Crossroads",
    17: "Junction with more than four arms (not roundabout)",
    18: "Using private drive or entrance",
}

VEHICLE_TYPE = {
    1: "Pedal cycle",
    2: "Motorcycle 50cc and under",
    3: "Motorcycle 125cc and under",
    4: "Motorcycle over 125cc and up to 500cc",
    5: "Motorcycle over 500cc",
    8: "Taxi/Private hire car",
    9: "Car",
    10: "Minibus (8 - 16 passenger seats)",
    11: "Bus or coach (17 or more pass seats)",
    16: "Ridden horse",
    17: "Agricultural vehicle",
    18: "Tram",
    19: "Van / Goods 3.5 tonnes mgw or under",
    20: "Goods over 3.5t. and under 7.5t",
    21: "Goods 7.5 tonnes mgw and over",
    22: "Mobility scooter",
    23: "Electric motorcycle",
    90: "Other vehicle",
    97: "Motorcycle - unknown cc",
    98: "Goods vehicle - unknown weight",
    99: "Unknown vehicle type (self rep only)",
}

# Vehicle types counted as "car" for the casualties-per-car distribution.
CAR_TYPE_CODES = (8, 9)

CASUALTY_CLASS = {1: "Driver or rider", 2: "Passenger", 3: "Pedestrian"}
CASUALTY_CLASS_OCCUPANT_CODES = (1, 2)

POLICE_ATTENDED = {
    1: "Yes",
    2: "No",
    3: "No - accident was reported using a self completion  form (self rep only)",
}

POLICE_FORCE = {
    1: "Metropolitan Police",
    3: "Cumbria",
    4: "Lancashire",
    5: "Merseyside",
    6: "Greater Manchester",
    7: "Cheshire",
    10: "Northumbria",
    11: "Durham",
    12: "North Yorkshire",
    13: "West Yorkshire",
    14: "South Yorkshire",
    16: "Humberside",
    17: "Cleveland",
    20: "West Midlands",
    21: "Staffordshire",
    22: "West Mercia",
    23: "Warwickshire",
    30: "Derbyshire",
    31: "Nottinghamshire",
    32: "Lincolnshire",
    33: "Leicestershire",
    34: "Northamptonshire",
    35: "Cambridgeshire",
    36: "Norfolk",
    37: "Suffolk",
    40: "Bedfordshire",
    41: "Hertfordshire",
    42: "Essex",
    43: "Thames Valley",
    44: "Hampshire",
    45: "Surrey",
    46: "Kent",
    47: "Sussex",
    48: "City of London",
    50: "Devon and Cornwall",
    52: "Avon and Somerset",
    53: "Gloucestershire",
    54: "Wiltshire",
    55: "Dorset",
    60: "North Wales",
    61: "Gwent",
    62: "South Wales",
    63: "Dyfed-Powys",
    91: "Northern",
    92: "Grampian",
    93: "Tayside",
    94: "Fife",
    95: "Lothian and Borders",
    96: "Central",
    97: "Strathclyde",
    98: "Dumfries and Galloway",
    99: "Police Scotland",
}

# (guide table, guide field) for every lookup that must match the guide verbatim.
GUIDED_LOOKUPS: Mapping[tuple[str, str], Mapping[int, str]] = {
    ("collision", "collision_severity"): SEVERITY,
    ("collision", "road_type"): ROAD_TYPE,
    ("collision", "light_conditions"): LIGHT_CONDITIONS,
    ("collision", "weather_conditions"): WEATHER,
    ("collision", "junction_detail_historic"): JUNCTION_DETAIL,
    ("collision", "junction_detail"): JUNCTION_DETAIL_NEW_GUIDED,
    ("collision", "police_force"): POLICE_FORCE,
    ("collision", "did_police_officer_attend_scene_of_accident"): POLICE_ATTENDED,
    ("vehicle", "vehicle_type"): VEHICLE_TYPE,
    ("casualty", "casualty_class"): CASUALTY_CLASS,
}


def verify_against_guide(guide: list[GuideCode]) -> list[str]:
    """Return one message per code whose label is absent from, or differs in, the guide."""
    by_key = {(row.table, row.field, row.code): row.label for row in guide}
    problems: list[str] = []
    for (table, field), mapping in GUIDED_LOOKUPS.items():
        for code, label in mapping.items():
            actual = by_key.get((table, field, str(code)))
            if actual is None:
                problems.append(f"{table}.{field} code {code} is not in the guide")
            elif actual != label:
                problems.append(
                    f"{table}.{field} code {code}: guide says {actual!r}, code has {label!r}"
                )
    return problems
