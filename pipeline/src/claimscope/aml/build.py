"""Parse the raw lists and write the index, the live panel data and the collision pool."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from claimscope.aml import ofac, sources, uk
from claimscope.aml.config import MatcherConfig
from claimscope.aml.index_io import INDEX_PATH, SanctionsData, read_index, write_index
from claimscope.aml.live import build_live, latest_collision_year, write_live
from claimscope.aml.pool import build_pool, write_pool
from claimscope.aml.types import Entry


@dataclass(frozen=True)
class BuildReport:
    entries: int
    names: int
    uk_entries: int
    ofac_entries: int
    index_bytes: int
    pool_items: int
    version: str


def parse_raw(raw: sources.RawSources) -> tuple[list[Entry], str]:
    """All entries (UK first, then OFAC, each in source order) and the UK as-of date."""
    uk_entries, uk_as_of = uk.parse_uk(raw.uk_xml)
    ofac_entries = ofac.parse_ofac(raw.sdn, raw.alt, raw.add)
    sources.record_all(raw, len(uk_entries), len(ofac_entries))
    return uk_entries + ofac_entries, uk_as_of


def _existing_config(path: Path) -> MatcherConfig:
    """Keep the tuned matcher settings across rebuilds; defaults on the very first build."""
    return read_index(path).config if path.exists() else MatcherConfig()


def build(*, force_download: bool = False) -> BuildReport:
    """Ingest, parse and write sanctions_index.json, live.json and the collision pool."""
    raw = sources.fetch_all(force=force_download)
    entries, uk_as_of = parse_raw(raw)
    pool = build_pool(entries)
    write_pool(pool)
    data = write_index(
        SanctionsData("", uk_as_of, raw.ofac_as_of, entries, _existing_config(INDEX_PATH))
    )
    live = build_live(entries, uk_as_of, raw.ofac_as_of, latest_collision_year())
    write_live(live)
    return BuildReport(
        entries=len(entries),
        names=sum(len(e.names) for e in entries),
        uk_entries=sum(1 for e in entries if e.list == "UK"),
        ofac_entries=sum(1 for e in entries if e.list == "OFAC"),
        index_bytes=INDEX_PATH.stat().st_size,
        pool_items=len(pool),
        version=data.version,
    )
