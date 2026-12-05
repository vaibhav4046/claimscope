"""The "ongoing" panel data: web/data/live.json (Live contract)."""

from __future__ import annotations

import json
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from claimscope.aml.types import Entry
from claimscope.manifest import utc_now_iso
from claimscope.paths import WEB_DATA_DIR

LIVE_PATH = WEB_DATA_DIR / "live.json"
STATS19_SUMMARY = WEB_DATA_DIR / "stats19_summary.json"
RECENT_LIMIT = 25
WINDOW_DAYS = 90
# Latest year of the STATS19 files named in the project brief, used until the data stage has
# written stats19_summary.json (which then takes precedence).
STATS19_BRIEF_LATEST_YEAR = 2024


def latest_collision_year(summary_path: Path = STATS19_SUMMARY) -> int:
    if summary_path.exists():
        years = json.loads(summary_path.read_text(encoding="utf-8")).get("years", [])
        if years:
            return int(max(years))
    return STATS19_BRIEF_LATEST_YEAR


def build_live(
    entries: list[Entry], uk_as_of: str, ofac_as_of: str, collision_year: int
) -> dict[str, Any]:
    """Recent UK designations are measured back from the list's own report date, not today."""
    uk = [e for e in entries if e.list == "UK"]
    dated = [e for e in uk if e.designated_on is not None]
    cutoff = (date.fromisoformat(uk_as_of) - timedelta(days=WINDOW_DAYS)).isoformat()
    recent_window = [e for e in dated if (e.designated_on or "") >= cutoff]
    by_regime = Counter(e.programs[0] if e.programs else "Unknown" for e in recent_window)
    newest = sorted(dated, key=lambda e: (e.designated_on or "", e.id), reverse=True)[:RECENT_LIMIT]
    return {
        "builtAt": utc_now_iso(),
        "sanctions": {
            "ukAsOf": uk_as_of,
            "ofacAsOf": ofac_as_of,
            "ukEntries": len(uk),
            "ofacEntries": len(entries) - len(uk),
            "ukDesignatedLast90Days": len(recent_window),
            "recentUk": [
                {
                    "id": e.id,
                    "name": e.primary_name,
                    "type": e.type,
                    "designatedOn": e.designated_on,
                    "regime": e.programs[0] if e.programs else "Unknown",
                }
                for e in newest
            ],
            "byRegimeLast90Days": [
                {"regime": regime, "count": count}
                for regime, count in sorted(by_regime.items(), key=lambda kv: (-kv[1], kv[0]))
            ],
        },
        "collisions": {"latestYearInData": collision_year},
    }


def write_live(live: dict[str, Any], path: Path = LIVE_PATH) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(live, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path
