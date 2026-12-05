/**
 * Synthetic sanctions entries. None is a real designation. Four are common names that
 * collide with ordinary claimants, one is a nonsense organisation used as a confirmed hit,
 * one is a nonsense person for exact-match tests, one is a vessel.
 */
import type { Live, SanctionsEntry, SanctionsIndex } from "../../lib/contracts";
import { normaliseName } from "../../tests/fixtures/reference-deps";
import { FIXED_DATE, FIXED_TIME, diffDays } from "./rng";

type NameKind = SanctionsEntry["names"][number]["kind"];

interface Seed {
  readonly id: string;
  readonly type: SanctionsEntry["type"];
  readonly primary: string;
  readonly aliases?: readonly string[];
  readonly dobYears: readonly number[];
  readonly countries: readonly string[];
  readonly program: string;
  readonly designatedOn: string | null;
}

const SEEDS: readonly Seed[] = [
  { id: "UK:FIXTURE-001", type: "person", primary: "John Smith", aliases: ["J Smith"], dobYears: [1961], countries: [], program: "Fixture regime A", designatedOn: "2025-11-20" },
  { id: "UK:FIXTURE-002", type: "person", primary: "Maria Garcia", dobYears: [1974], countries: [], program: "Fixture regime A", designatedOn: "2025-12-02" },
  { id: "OFAC:FIXTURE-003", type: "person", primary: "Ali Hassan", dobYears: [1969], countries: [], program: "FIXTURE-PROGRAM-B", designatedOn: "2024-03-14" },
  { id: "OFAC:FIXTURE-004", type: "person", primary: "Wei Zhang", dobYears: [1982], countries: [], program: "FIXTURE-PROGRAM-B", designatedOn: null },
  { id: "OFAC:FIXTURE-005", type: "organisation", primary: "Quillfeather Auto Holdings Ltd", aliases: ["Quillfeather Auto"], dobYears: [], countries: ["GB"], program: "FIXTURE-PROGRAM-B", designatedOn: "2024-09-09" },
  { id: "UK:FIXTURE-006", type: "person", primary: "Ivan Petrovic Dromgoole", dobYears: [1958], countries: ["RU"], program: "Fixture regime A", designatedOn: "2025-10-30" },
  { id: "UK:FIXTURE-007", type: "vessel", primary: "MV Fixture Star", dobYears: [], countries: [], program: "Fixture regime C", designatedOn: "2025-08-15" },
];

const LIST_URL = "https://example.invalid/fixture-sanctions";
const LICENCE = "Synthetic test fixture, no third-party data";
const RECENT_DAYS = 90;

function toEntry(seed: Seed): SanctionsEntry {
  const name = (value: string, kind: NameKind) => ({ value, normalised: normaliseName(value), kind });
  return {
    id: seed.id,
    list: seed.id.startsWith("UK:") ? "UK" : "OFAC",
    type: seed.type,
    primaryName: seed.primary,
    names: [name(seed.primary, "primary"), ...(seed.aliases ?? []).map((alias) => name(alias, "weak_alias"))],
    dobYears: [...seed.dobYears],
    countries: [...seed.countries],
    programs: [seed.program],
    designatedOn: seed.designatedOn,
    sourceUrl: `${LIST_URL}/${seed.id.replace(":", "-")}`,
  };
}

export function buildSanctionsIndex(): SanctionsIndex {
  const entries = SEEDS.map(toEntry);
  const count = (list: "UK" | "OFAC"): number => entries.filter((e) => e.list === list).length;
  return {
    version: "fixture-1",
    builtAt: FIXED_TIME,
    lists: [
      { id: "UK", name: "UK sanctions list (synthetic fixture entries)", asOf: FIXED_DATE, entryCount: count("UK"), url: LIST_URL, licence: LICENCE },
      { id: "OFAC", name: "OFAC list (synthetic fixture entries)", asOf: FIXED_DATE, entryCount: count("OFAC"), url: LIST_URL, licence: LICENCE },
    ],
    entries,
  };
}

export function buildLive(index: SanctionsIndex): Live {
  const uk = index.entries.filter((e) => e.list === "UK");
  const recent = uk
    .filter((e): e is SanctionsEntry & { designatedOn: string } => e.designatedOn !== null && diffDays(FIXED_DATE, e.designatedOn) <= RECENT_DAYS)
    .sort((a, b) => b.designatedOn.localeCompare(a.designatedOn));
  const regimes = new Map<string, number>();
  for (const e of recent) regimes.set(e.programs[0], (regimes.get(e.programs[0]) ?? 0) + 1);
  return {
    builtAt: FIXED_TIME,
    sanctions: {
      ukAsOf: FIXED_DATE,
      ofacAsOf: FIXED_DATE,
      ukEntries: uk.length,
      ofacEntries: index.entries.length - uk.length,
      ukDesignatedLast90Days: recent.length,
      recentUk: recent.map((e) => ({ id: e.id, name: e.primaryName, type: e.type, designatedOn: e.designatedOn, regime: e.programs[0] })),
      byRegimeLast90Days: [...regimes].map(([regime, count]) => ({ regime, count })),
    },
    collisions: { latestYearInData: 2024 },
  };
}
