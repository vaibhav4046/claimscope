"""Read and write web/data/sanctions_index.json (SanctionsIndex plus the "matcher" block)."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from claimscope.aml.config import MatcherConfig, config_from_json, config_to_json
from claimscope.aml.types import Entry, entry_from_json, entry_to_json
from claimscope.manifest import utc_now_iso
from claimscope.paths import WEB_DATA_DIR

INDEX_PATH = WEB_DATA_DIR / "sanctions_index.json"
UK_LIST_URL = "https://www.gov.uk/government/publications/the-uk-sanctions-list"
OFAC_LIST_URL = "https://ofac.treasury.gov/specially-designated-nationals-and-blocked-persons-list-sdn-human-readable-lists"


@dataclass(frozen=True)
class SanctionsData:
    """Everything stored in the index file, parsed."""

    version: str
    uk_as_of: str
    ofac_as_of: str
    entries: list[Entry]
    config: MatcherConfig


def _fingerprint(entries: list[dict[str, Any]], config: dict[str, Any]) -> str:
    payload = json.dumps([entries, config], ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:10]


def write_index(data: SanctionsData, path: Path = INDEX_PATH) -> SanctionsData:
    """Serialise compactly and return the data with its content-derived version filled in."""
    entries = [entry_to_json(e) for e in data.entries]
    config = config_to_json(data.config)
    version = f"{data.uk_as_of}+{data.ofac_as_of}+{_fingerprint(entries, config)}"
    uk_count = sum(1 for e in data.entries if e.list == "UK")
    document = {
        "version": version,
        "builtAt": utc_now_iso(),
        "lists": [
            {
                "id": "UK",
                "name": "UK Sanctions List",
                "asOf": data.uk_as_of,
                "entryCount": uk_count,
                "url": UK_LIST_URL,
                "licence": "Open Government Licence v3.0",
            },
            {
                "id": "OFAC",
                "name": "OFAC Specially Designated Nationals (SDN) List",
                "asOf": data.ofac_as_of,
                "entryCount": len(data.entries) - uk_count,
                "url": OFAC_LIST_URL,
                "licence": "US government work, public domain",
            },
        ],
        "matcher": config,
        "entries": entries,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(document, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    return SanctionsData(version, data.uk_as_of, data.ofac_as_of, data.entries, data.config)


def read_index(path: Path = INDEX_PATH) -> SanctionsData:
    raw = json.loads(path.read_text(encoding="utf-8"))
    as_of = {item["id"]: item["asOf"] for item in raw["lists"]}
    return SanctionsData(
        version=str(raw["version"]),
        uk_as_of=as_of["UK"],
        ofac_as_of=as_of["OFAC"],
        entries=[entry_from_json(e) for e in raw["entries"]],
        config=config_from_json(raw["matcher"]),
    )
