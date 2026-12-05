"""Download the raw sanctions files into data/raw and record them for the manifest."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx

from claimscope.aml.ofac import OFAC_BASE_URL
from claimscope.aml.uk import UK_XML_URL
from claimscope.fetch import USER_AGENT, Download, download
from claimscope.manifest import SourceRecord, record_source
from claimscope.paths import raw_dir

UK_FILE = "UK-Sanctions-List.xml"
OFAC_FILES = ("SDN.CSV", "ALT.CSV", "ADD.CSV")
UK_LICENCE = "Open Government Licence v3.0"
UK_ATTRIBUTION = (
    "UK Sanctions List, Foreign, Commonwealth and Development Office (FCDO). Contains public "
    "sector information licensed under the Open Government Licence v3.0."
)
OFAC_LICENCE = "US government work, public domain"
OFAC_ATTRIBUTION = (
    "U.S. Department of the Treasury, Office of Foreign Assets Control (OFAC), Specially "
    "Designated Nationals and Blocked Persons List."
)
_PUBLISHED_PATH_DATE = re.compile(r"/(\d{4}-\d{2}-\d{2})/")


@dataclass(frozen=True)
class RawSources:
    uk_xml: Path
    sdn: Path
    alt: Path
    add: Path
    ofac_as_of: str
    downloads: dict[str, Download]


def ofac_publish_date() -> str | None:
    """Publication date taken from the signed storage URL the OFAC service redirects to.

    The CSV exports carry no date. The redirect target embeds the publication folder
    (.../Published/<id>/2026-12-01/...), which is the only machine-readable date available.
    """
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(follow_redirects=False, timeout=60.0, headers=headers) as client:
        response = client.get(f"{OFAC_BASE_URL}/SDN.CSV")
    match = _PUBLISHED_PATH_DATE.search(response.headers.get("location", ""))
    return match.group(1) if match else None


def fetch_all(*, force: bool = False) -> RawSources:
    """Download (or reuse) all four files and resolve the OFAC publication date."""
    uk_dir = raw_dir("uk_sanctions")
    ofac_dir = raw_dir("ofac_sdn")
    downloads = {UK_FILE: download(UK_XML_URL, uk_dir / UK_FILE, force=force)}
    for name in OFAC_FILES:
        downloads[name] = download(f"{OFAC_BASE_URL}/{name}", ofac_dir / name, force=force)
    as_of_file = ofac_dir / "as_of.txt"
    if force or not as_of_file.exists():
        published = ofac_publish_date() or datetime.now(UTC).date().isoformat()
        as_of_file.write_text(published + "\n", encoding="utf-8")
    return RawSources(
        uk_xml=uk_dir / UK_FILE,
        sdn=ofac_dir / "SDN.CSV",
        alt=ofac_dir / "ALT.CSV",
        add=ofac_dir / "ADD.CSV",
        ofac_as_of=as_of_file.read_text(encoding="utf-8").strip(),
        downloads=downloads,
    )


def _retrieved_at(path: Path) -> str:
    """File modification time, which is the retrieval time even when the download was cached."""
    return datetime.fromtimestamp(path.stat().st_mtime, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def record_all(sources: RawSources, uk_rows: int, sdn_rows: int) -> None:
    """Write one manifest record per raw file with its hash, licence and attribution."""
    plan = (
        ("uk_sanctions_list_xml", "UK Sanctions List (XML)", UK_XML_URL, UK_FILE, uk_rows),
        ("ofac_sdn_csv", "OFAC SDN list", f"{OFAC_BASE_URL}/SDN.CSV", "SDN.CSV", sdn_rows),
        ("ofac_alt_csv", "OFAC SDN aliases", f"{OFAC_BASE_URL}/ALT.CSV", "ALT.CSV", None),
        ("ofac_add_csv", "OFAC SDN addresses", f"{OFAC_BASE_URL}/ADD.CSV", "ADD.CSV", None),
    )
    for source_id, name, url, file_name, rows in plan:
        fetched = sources.downloads[file_name]
        is_uk = source_id.startswith("uk_")
        record_source(
            SourceRecord(
                id=source_id,
                name=name,
                url=url,
                retrievedAt=_retrieved_at(fetched.path),
                sha256=fetched.sha256,
                bytes=fetched.bytes,
                rows=rows,
                licence=UK_LICENCE if is_uk else OFAC_LICENCE,
                attribution=UK_ATTRIBUTION if is_uk else OFAC_ATTRIBUTION,
            )
        )
