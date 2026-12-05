"""Download STATS19 CSVs and the DfT data guide, recording every file in the source manifest.

DfT publishes one CSV per table and year. The 2020 files are no longer served (404), and the
claims window is 2022 to 2024, so the pipeline uses 2021 to 2024.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import duckdb

from claimscope.fetch import download
from claimscope.manifest import SourceRecord, record_source, utc_now_iso
from claimscope.paths import ensure_dirs, raw_dir

BASE_URL = "https://data.dft.gov.uk/road-accidents-safety-data"
GUIDE_URL = (
    "https://assets.publishing.service.gov.uk/media/691c6440e39a085bda43eed6/"
    "dft-road-casualty-statistics-road-safety-open-dataset-data-guide-2024.xlsx"
)
GUIDE_FILENAME = "dft-road-safety-open-dataset-data-guide-2024.xlsx"
YEARS = (2021, 2022, 2023, 2024)
KINDS = ("collision", "vehicle", "casualty")
LICENCE = "Open Government Licence v3.0"
ATTRIBUTION = "Department for Transport, Road Safety Data"


@dataclass(frozen=True)
class RemoteFile:
    source_id: str
    name: str
    url: str
    filename: str
    is_csv: bool


def remote_files() -> list[RemoteFile]:
    """Every file the stage needs, in download order. The guide comes last."""
    files = [
        RemoteFile(
            source_id=f"stats19_{kind}_{year}",
            name=f"STATS19 {kind} {year}",
            url=f"{BASE_URL}/dft-road-casualty-statistics-{kind}-{year}.csv",
            filename=f"dft-road-casualty-statistics-{kind}-{year}.csv",
            is_csv=True,
        )
        for year in YEARS
        for kind in KINDS
    ]
    files.append(
        RemoteFile(
            "stats19_data_guide",
            "STATS19 road safety data guide 2024",
            GUIDE_URL,
            GUIDE_FILENAME,
            False,
        )
    )
    return files


def _csv_rows(path: Path) -> int:
    with duckdb.connect() as con:
        row = con.execute(
            "SELECT COUNT(*) FROM read_csv(?, all_varchar=true)", [str(path)]
        ).fetchone()
    if row is None:
        raise RuntimeError(f"could not count rows in {path}")
    return int(row[0])


def download_all(destination: Path | None = None) -> Path:
    """Fetch every file (cached files are reused) and record each one. Returns the folder."""
    ensure_dirs()
    folder = destination or raw_dir("stats19")
    for remote in remote_files():
        result = download(remote.url, folder / remote.filename)
        record_source(
            SourceRecord(
                id=remote.source_id,
                name=remote.name,
                url=remote.url,
                retrievedAt=utc_now_iso(),
                sha256=result.sha256,
                bytes=result.bytes,
                rows=_csv_rows(result.path) if remote.is_csv else None,
                licence=LICENCE,
                attribution=ATTRIBUTION,
            )
        )
    return folder
