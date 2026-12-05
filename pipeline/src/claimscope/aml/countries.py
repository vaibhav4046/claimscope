"""Country names as printed on the UK and OFAC lists, mapped to ISO 3166 alpha-2 codes.

The lists use free text ("Korea, North", "USSR (now Moldova)", "Region: Crimea"), so resolution
is a lookup table plus two rewrites: "now X" or "currently X" keeps the modern country, and a
"Region:" prefix is dropped. Unresolvable text returns None and the caller decides what to keep.
"""

from __future__ import annotations

import re

_TABLE = """
AF=afghanistan|AL=albania|DZ=algeria|AD=andorra|AO=angola|AG=antigua and barbuda|AR=argentina
AM=armenia|AW=aruba|AU=australia|AT=austria|AZ=azerbaijan|BS=bahamas, the|bahamas|BH=bahrain
BD=bangladesh|BB=barbados|BY=belarus|BE=belgium|BZ=belize|BJ=benin|BM=bermuda|BT=bhutan
BO=bolivia|BA=bosnia and herzegovina|BW=botswana|BR=brazil|BN=brunei|BG=bulgaria|BF=burkina faso
MM=burma|myanmar|BI=burundi|CV=cabo verde|cape verde|KH=cambodia|CM=cameroon|CA=canada
KY=cayman islands|CF=central african republic|TD=chad|CL=chile|CN=china|CO=colombia|KM=comoros
CG=congo|congo, republic of the|CD=congo (democratic republic)|congo, democratic republic of the
CR=costa rica|CI=cote d ivoire|cote d'ivoire|HR=croatia|CU=cuba|CW=curacao|CY=cyprus
CZ=czech republic|czechia|DK=denmark|DJ=djibouti|DM=dominica|DO=dominican republic|EC=ecuador
EG=egypt|SV=el salvador|GQ=equatorial guinea|ER=eritrea|EE=estonia|SZ=eswatini|ET=ethiopia
FJ=fiji|FI=finland|FR=france|GA=gabon|GM=the gambia|gambia|GE=georgia|DE=germany
former german democratic republic|GH=ghana|GI=gibraltar|GR=greece|GD=grenada|GT=guatemala
GG=guernsey|GN=guinea|GW=guinea-bissau|GY=guyana|HT=haiti|HN=honduras|HK=hong kong|HU=hungary
IS=iceland|IN=india|ID=indonesia|IR=iran|IQ=iraq|IE=ireland|IL=israel|IT=italy|JM=jamaica
JP=japan|JE=jersey|JO=jordan|KZ=kazakhstan|KE=kenya|KP=korea, north|north korea|dprk
KR=korea, south|south korea|XK=kosovo|KW=kuwait|KG=kyrgyzstan|LA=laos|LV=latvia|LB=lebanon
LS=lesotho|LR=liberia|LY=libya|LI=liechtenstein|LT=lithuania|LU=luxembourg|MO=macau
MG=madagascar|MW=malawi|MY=malaysia|MV=maldives|ML=mali|MT=malta|IM=man, isle of|isle of man
MH=marshall islands|MR=mauritania|MU=mauritius|MX=mexico|MD=moldova|MC=monaco|MN=mongolia
ME=montenegro|MA=morocco|MZ=mozambique|NA=namibia|NP=nepal|NL=netherlands|NZ=new zealand
NI=nicaragua|NE=niger|NG=nigeria|MK=north macedonia, the republic of|north macedonia|NO=norway
OM=oman|PK=pakistan|PW=palau|PS=palestinian|occupied palestinian territories|west bank|gaza
PA=panama|PY=paraguay|PE=peru|PH=philippines|PL=poland|PT=portugal|QA=qatar|RO=romania
RU=russia|russian federation|russia (ussr)|RW=rwanda|KN=saint kitts and nevis|st kitts and nevis
LC=saint lucia|st lucia|VC=saint vincent and the grenadines|WS=samoa|SM=san marino
SA=saudi arabia|SN=senegal|RS=serbia|SC=seychelles|SL=sierra leone|SG=singapore|SK=slovakia
SI=slovenia|SO=somalia|ZA=south africa|SS=south sudan|ES=spain|LK=sri lanka|SD=sudan
SR=suriname|SE=sweden|CH=switzerland|SY=syria|TW=taiwan|TJ=tajikistan|TZ=tanzania|TH=thailand
TG=togo|TT=trinidad and tobago|TN=tunisia|TR=turkey|TM=turkmenistan|UG=uganda|UA=ukraine
AE=united arab emirates|GB=united kingdom|US=united states|UY=uruguay|UZ=uzbekistan|VU=vanuatu
VE=venezuela|VN=vietnam|VG=virgin islands, british|YE=yemen|ZM=zambia|ZW=zimbabwe
"""

_NOW_PATTERN = re.compile(r"(?:now|currently)\s+(?:the\s+)?(?:republic of\s+)?([a-z ,()]+)")
_FORMER_UNION_REPUBLICS = {
    "kazakh ssr": "KZ",
    "kazakh soviet socialist republic": "KZ",
    "kyrgyz ssr": "KG",
    "ukrainian ssr": "UA",
    "uzbekistan ssr": "UZ",
    "belarusian ssr": "BY",
    "moldovan ssr": "MD",
    "russian sfsr": "RU",
    "russian soviet federative socialist republic": "RU",
    "komi assr": "RU",
    "yakut autonomous ssr": "RU",
    "crimea": "UA",
}


def _build_lookup() -> dict[str, str]:
    lookup: dict[str, str] = {}
    code = ""
    for chunk in _TABLE.replace("\n", "|").split("|"):
        piece = chunk.strip()
        if not piece:
            continue
        if "=" in piece:
            code, piece = piece.split("=", 1)
        lookup[piece] = code
    return lookup


_LOOKUP = _build_lookup()


def to_alpha2(raw: str) -> str | None:
    """ISO 3166 alpha-2 code for a list country string, or None when it cannot be resolved."""
    text = raw.strip().rstrip(".").lower().removeprefix("region:").strip()
    if text in _LOOKUP:
        return _LOOKUP[text]
    for prefix, code in _FORMER_UNION_REPUBLICS.items():
        if text.startswith(prefix):
            return code
    match = _NOW_PATTERN.search(text)
    if match:
        candidate = match.group(1).strip(" ,()")
        return _LOOKUP.get(candidate)
    return None


def country_code(raw: str) -> str | None:
    """Alpha-2 code where known, otherwise the source text uppercased; None for blank markers."""
    text = raw.strip()
    if not text or text == "-0-":
        return None
    return to_alpha2(text) or text.upper()
