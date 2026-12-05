"""Police force to region mapping and a small gazetteer of towns with real postcode districts.

Only postcode DISTRICTS (the outward code, for example LS6) are ever generated, never a full
postcode. Towns are used for synthetic addresses and supplier names.
"""

from __future__ import annotations

from typing import Final

REGION_FORCES: Final = {
    "London": ("Metropolitan Police", "City of London"),
    "South East": ("Thames Valley", "Hampshire", "Surrey", "Kent", "Sussex"),
    "South West": (
        "Devon and Cornwall",
        "Avon and Somerset",
        "Gloucestershire",
        "Wiltshire",
        "Dorset",
    ),
    "East of England": (
        "Bedfordshire",
        "Hertfordshire",
        "Essex",
        "Cambridgeshire",
        "Norfolk",
        "Suffolk",
    ),
    "East Midlands": (
        "Derbyshire",
        "Nottinghamshire",
        "Lincolnshire",
        "Leicestershire",
        "Northamptonshire",
    ),
    "West Midlands": ("West Midlands", "Staffordshire", "West Mercia", "Warwickshire"),
    "Yorkshire and The Humber": (
        "North Yorkshire",
        "West Yorkshire",
        "South Yorkshire",
        "Humberside",
    ),
    "North West": ("Cumbria", "Lancashire", "Merseyside", "Greater Manchester", "Cheshire"),
    "North East": ("Northumbria", "Durham", "Cleveland"),
    "Wales": ("North Wales", "Gwent", "South Wales", "Dyfed-Powys"),
    "Scotland": (
        "Northern",
        "Grampian",
        "Tayside",
        "Fife",
        "Lothian and Borders",
        "Central",
        "Strathclyde",
        "Dumfries and Galloway",
        "Police Scotland",
    ),
}
REGIONS: Final = tuple(REGION_FORCES)
FORCE_REGION: Final = {
    force: region for region, forces in REGION_FORCES.items() for force in forces
}

# (town, postcode districts). Several districts per town so addresses do not all collapse.
REGION_TOWNS: Final = {
    "London": (
        ("London", ("E1", "E8", "N7", "NW3", "SE15", "SW9", "W12", "SE1")),
        ("Croydon", ("CR0", "CR2")),
        ("Ilford", ("IG1", "IG3")),
        ("Bromley", ("BR1", "BR2")),
        ("Harrow", ("HA1", "HA2")),
        ("Romford", ("RM1", "RM7")),
        ("Enfield", ("EN1", "EN3")),
    ),
    "South East": (
        ("Reading", ("RG1", "RG2")),
        ("Southampton", ("SO14", "SO15")),
        ("Brighton", ("BN1", "BN2")),
        ("Guildford", ("GU1", "GU2")),
        ("Canterbury", ("CT1", "CT2")),
        ("Oxford", ("OX1", "OX4")),
        ("Slough", ("SL1", "SL2")),
        ("Portsmouth", ("PO1", "PO4")),
    ),
    "South West": (
        ("Bristol", ("BS1", "BS5", "BS8")),
        ("Plymouth", ("PL1", "PL4")),
        ("Exeter", ("EX1", "EX4")),
        ("Bath", ("BA1", "BA2")),
        ("Swindon", ("SN1", "SN2")),
        ("Bournemouth", ("BH1", "BH7")),
        ("Gloucester", ("GL1", "GL2")),
        ("Truro", ("TR1", "TR2")),
    ),
    "East of England": (
        ("Norwich", ("NR1", "NR3")),
        ("Cambridge", ("CB1", "CB4")),
        ("Ipswich", ("IP1", "IP4")),
        ("Luton", ("LU1", "LU2")),
        ("Chelmsford", ("CM1", "CM2")),
        ("Colchester", ("CO1", "CO3")),
        ("Peterborough", ("PE1", "PE2")),
        ("Watford", ("WD17", "WD18")),
    ),
    "East Midlands": (
        ("Nottingham", ("NG1", "NG7")),
        ("Leicester", ("LE1", "LE2")),
        ("Derby", ("DE1", "DE22")),
        ("Lincoln", ("LN1", "LN5")),
        ("Northampton", ("NN1", "NN5")),
        ("Mansfield", ("NG18", "NG19")),
        ("Chesterfield", ("S40", "S41")),
        ("Loughborough", ("LE11", "LE12")),
    ),
    "West Midlands": (
        ("Birmingham", ("B1", "B15", "B29", "B33")),
        ("Coventry", ("CV1", "CV2")),
        ("Wolverhampton", ("WV1", "WV10")),
        ("Stoke-on-Trent", ("ST1", "ST4")),
        ("Walsall", ("WS1", "WS2")),
        ("Worcester", ("WR1", "WR2")),
        ("Telford", ("TF1", "TF3")),
        ("Solihull", ("B90", "B91")),
    ),
    "Yorkshire and The Humber": (
        ("Leeds", ("LS1", "LS6", "LS11")),
        ("Sheffield", ("S1", "S6", "S10")),
        ("Bradford", ("BD1", "BD5")),
        ("Hull", ("HU1", "HU5")),
        ("York", ("YO1", "YO10")),
        ("Huddersfield", ("HD1", "HD4")),
        ("Wakefield", ("WF1", "WF2")),
        ("Doncaster", ("DN1", "DN4")),
    ),
    "North West": (
        ("Manchester", ("M1", "M14", "M20")),
        ("Liverpool", ("L1", "L8", "L15")),
        ("Preston", ("PR1", "PR2")),
        ("Bolton", ("BL1", "BL3")),
        ("Stockport", ("SK1", "SK4")),
        ("Blackpool", ("FY1", "FY4")),
        ("Warrington", ("WA1", "WA4")),
        ("Carlisle", ("CA1", "CA2")),
    ),
    "North East": (
        ("Newcastle upon Tyne", ("NE1", "NE6")),
        ("Sunderland", ("SR1", "SR4")),
        ("Middlesbrough", ("TS1", "TS5")),
        ("Durham", ("DH1", "DH7")),
        ("Gateshead", ("NE8", "NE9")),
        ("Darlington", ("DL1", "DL3")),
        ("Hartlepool", ("TS24", "TS25")),
    ),
    "Wales": (
        ("Cardiff", ("CF10", "CF24")),
        ("Swansea", ("SA1", "SA2")),
        ("Newport", ("NP19", "NP20")),
        ("Wrexham", ("LL11", "LL13")),
        ("Bangor", ("LL57",)),
        ("Aberystwyth", ("SY23",)),
        ("Llanelli", ("SA15", "SA14")),
    ),
    "Scotland": (
        ("Glasgow", ("G1", "G12", "G41")),
        ("Edinburgh", ("EH1", "EH6", "EH10")),
        ("Aberdeen", ("AB10", "AB25")),
        ("Dundee", ("DD1", "DD4")),
        ("Inverness", ("IV1", "IV2")),
        ("Stirling", ("FK8", "FK9")),
        ("Paisley", ("PA1", "PA2")),
        ("Perth", ("PH1", "PH2")),
    ),
}
