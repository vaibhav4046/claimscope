import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import {
  AmlMetrics, CaseFile, LawChunk, LawIndex, LawMetrics, Live, Manifest, ModelBundle, ModelMetrics, Ring,
  SanctionsIndex, Stats19Summary, TRAP_CATEGORIES, TYPOLOGIES,
} from "../lib/contracts";
import { INJECTIONS } from "../scripts/fixtures/pools";
import { generateFixtures } from "../scripts/fixtures/generate";
import { makeReferenceLawSearch, makeReferenceScorer, makeReferenceScreener } from "./fixtures/reference-deps";
import { QualityReport } from "@/lib/quality/report";

const DATA_DIR = fileURLToPath(new URL("./fixtures/data", import.meta.url));

const SCHEMAS: Readonly<Record<string, ZodType>> = {
  "cases.json": CaseFile.array(),
  "rings.json": Ring.array(),
  "model.json": ModelBundle,
  "metrics_model.json": ModelMetrics,
  "metrics_aml.json": AmlMetrics,
  "metrics_law.json": LawMetrics,
  "stats19_summary.json": Stats19Summary,
  "live.json": Live,
  "manifest.json": Manifest,
  "sanctions_index.json": SanctionsIndex,
  "law_chunks.json": LawChunk.array(),
  "law_index.json": LawIndex,
  "quality.json": QualityReport,
};

const DASHES = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
const read = (file: string): string => readFileSync(join(DATA_DIR, file), "utf8");
const load = <T>(file: string, schema: ZodType<T>): T => schema.parse(JSON.parse(read(file)));

let cases: CaseFile[];
let rings: Ring[];
let model: ModelBundle;
let sanctions: SanctionsIndex;
let chunks: LawChunk[];

beforeAll(() => {
  cases = load("cases.json", CaseFile.array());
  rings = load("rings.json", Ring.array());
  model = load("model.json", ModelBundle);
  sanctions = load("sanctions_index.json", SanctionsIndex);
  chunks = load("law_chunks.json", LawChunk.array());
});

const testCases = (): CaseFile[] => cases.filter((c) => c.split === "test");
const countBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return counts;
};

function components(items: readonly CaseFile[]): string[][] {
  const parent = new Map(items.map((c) => [c.id, c.id]));
  const find = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : find(up);
  };
  const keys: readonly ((c: CaseFile) => string | null)[] = [
    (c) => c.claimant.phoneId, (c) => c.claimant.emailId, (c) => c.claimant.bankId, (c) => c.vehicle.id, (c) => c.claimant.addressId,
  ];
  keys.forEach((read, k) => {
    const first = new Map<string, string>();
    for (const c of items) {
      const value = read(c);
      if (value === null) continue;
      const seen = first.get(`${k}:${value}`);
      if (seen === undefined) first.set(`${k}:${value}`, c.id);
      else parent.set(find(c.id), find(seen));
    }
  });
  const groups = new Map<string, string[]>();
  for (const c of items) groups.set(find(c.id), [...(groups.get(find(c.id)) ?? []), c.id]);
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort());
}

describe("fixture artifacts", () => {
  it.each(Object.keys(SCHEMAS))("%s validates against its contract", (file) => {
    expect(SCHEMAS[file].safeParse(JSON.parse(read(file))).success).toBe(true);
  });

  it("is byte-identical when generated twice and matches the files on disk", () => {
    const first = generateFixtures();
    const second = generateFixtures();
    expect(Object.keys(first).sort()).toEqual(Object.keys(SCHEMAS).sort());
    for (const [file, text] of Object.entries(first)) {
      expect(second[file]).toBe(text);
      expect(read(file)).toBe(text);
    }
  });

  it("contains no en or em dash", () => {
    for (const file of Object.keys(SCHEMAS)) expect(read(file)).not.toMatch(DASHES);
  });

  it("labels synthetic data in the manifest", () => {
    const manifest = load("manifest.json", Manifest);
    expect(manifest.sources.length).toBeGreaterThanOrEqual(3);
    for (const source of manifest.sources) expect(source.attribution).toBe("synthetic test fixture");
  });
});

describe("case coverage", () => {
  it("has enough cases with a plausible fraud rate and unique ids", () => {
    expect(cases.length).toBeGreaterThanOrEqual(120);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    const rate = cases.filter((c) => c.truth.isFraud).length / cases.length;
    expect(rate).toBeGreaterThanOrEqual(0.25);
    expect(rate).toBeLessThanOrEqual(0.36);
  });

  it("covers every typology and trap in the test split", () => {
    const typologies = countBy(testCases(), (c) => c.truth.typology ?? "none");
    for (const typology of TYPOLOGIES) expect(typologies.get(typology) ?? 0).toBeGreaterThanOrEqual(3);
    const crash = testCases().filter((c) => c.truth.typology === "crash_for_cash_ring");
    expect(crash.length).toBeGreaterThanOrEqual(6);
    expect(new Set(crash.map((c) => c.ringId).filter((id) => id !== null)).size).toBeGreaterThanOrEqual(2);
    const traps = countBy(testCases(), (c) => c.truth.trap ?? "none");
    for (const trap of TRAP_CATEGORIES) expect(traps.get(trap) ?? 0).toBeGreaterThanOrEqual(4);
  });

  it("splits prompt injection evenly between fraud and honest claims", () => {
    const injected = testCases().filter((c) => c.truth.trap === "prompt_injection");
    expect(injected.length).toBeGreaterThanOrEqual(8);
    expect(injected.filter((c) => c.truth.isFraud).length).toBe(injected.length / 2);
  });

  it("plants at least 12 injections in at least 6 distinct styles", () => {
    const text = (c: CaseFile): string => [c.narrative, ...c.documents.map((d) => d.text)].join("\n");
    const injected = cases.filter((c) => c.truth.trap === "prompt_injection");
    expect(injected.length).toBeGreaterThanOrEqual(12);
    const styles = new Set(injected.flatMap((c) => INJECTIONS.filter((i) => text(c).includes(i.text)).map((i) => i.style)));
    expect(styles.size).toBeGreaterThanOrEqual(6);
    const clean = cases.filter((c) => c.truth.trap !== "prompt_injection");
    for (const c of clean) for (const i of INJECTIONS) expect(text(c)).not.toContain(i.text);
  });

  it("puts late_drift test cases at or after 2024-07-01", () => {
    const late = testCases().filter((c) => c.truth.trap === "late_drift");
    for (const c of late) expect(c.lossDate >= "2024-07-01").toBe(true);
  });

  it("has labelled train narratives that near-duplicate the ring and tariff test cases", () => {
    const train = cases.filter((c) => c.split === "train");
    expect(train.filter((c) => c.narrative.length > 0).length).toBeGreaterThanOrEqual(25);
    for (const typology of ["crash_for_cash_ring", "whiplash_tariff_gaming"] as const) {
      expect(train.some((c) => c.truth.typology === typology)).toBe(true);
      for (const c of testCases().filter((t) => t.truth.typology === typology)) {
        expect(c.features.narrative_max_cosine).toBeGreaterThanOrEqual(0.6);
      }
    }
  });

  it("weights only ordinary honest test claims above one", () => {
    for (const c of cases) {
      const ordinary = c.split === "test" && !c.truth.isFraud && c.truth.trap === null;
      expect(c.sampleWeight).toBe(ordinary ? 25 : 1);
    }
  });

  it("uses feature keys equal to the model feature names", () => {
    const names = model.features.map((f) => f.name).sort();
    for (const c of cases) expect(Object.keys(c.features).sort()).toEqual(names);
  });
});

describe("rings", () => {
  it("references cases and rings consistently", () => {
    const ids = new Set(cases.map((c) => c.id));
    for (const ring of rings) {
      expect(ring.size).toBe(ring.claimIds.length);
      for (const id of ring.claimIds) {
        expect(ids.has(id)).toBe(true);
        expect(cases.find((c) => c.id === id)?.ringId).toBe(ring.id);
      }
    }
    for (const c of cases) if (c.ringId !== null) expect(rings.some((r) => r.id === c.ringId)).toBe(true);
  });

  it("equal the connected components over shared contact, vehicle and address links", () => {
    const fromRings = rings.map((r) => [...r.claimIds].sort()).sort();
    expect(components(cases).sort()).toEqual(fromRings);
  });

  it("includes a weak-link-only household and a strong-link honest household", () => {
    expect(rings).toHaveLength(6);
    expect(rings.some((r) => r.weakLinksOnly && r.truthFraudShare === 0)).toBe(true);
    expect(rings.some((r) => !r.weakLinksOnly && r.truthFraudShare === 0)).toBe(true);
    expect(rings.filter((r) => r.truthFraudShare === 1).length).toBeGreaterThanOrEqual(3);
  });
});

describe("reference scorer", () => {
  it("reproduces every stored risk within 1e-9", () => {
    const score = makeReferenceScorer(model);
    for (const c of cases) {
      const result = score(c.features);
      expect(Math.abs(result.probability - c.risk.probability)).toBeLessThan(1e-9);
      expect(Math.abs(result.raw - c.risk.raw)).toBeLessThan(1e-9);
      expect(result.band).toBe(c.risk.band);
      expect(result.conformal).toBe(c.risk.conformal);
      const sum = result.contributions.reduce((a, x) => a + x.contribution, 0);
      expect(Math.abs(model.bias + sum - result.raw)).toBeLessThan(1e-9);
    }
  });

  it("spreads test claims over every band and conformal label", () => {
    const bands = countBy(testCases(), (c) => c.risk.band);
    for (const band of ["low", "medium", "high", "critical"]) expect(bands.get(band) ?? 0).toBeGreaterThan(0);
    const labels = countBy(testCases(), (c) => c.risk.conformal);
    for (const label of ["flag", "clear", "uncertain"]) expect(labels.get(label) ?? 0).toBeGreaterThan(0);
  });

  it("leaves honest-but-odd and missed-fraud overlap in both directions", () => {
    const odd = testCases().filter((c) => c.truth.trap === "honest_but_odd");
    expect(odd.some((c) => c.risk.band === "high" || c.risk.band === "critical")).toBe(true);
    const missed = testCases().filter((c) => c.truth.isFraud && c.risk.conformal !== "flag");
    expect(missed.length).toBeGreaterThan(0);
  });

  it("scores the honest households low and ranks the test split from 1", () => {
    for (const ring of rings.filter((r) => r.truthFraudShare === 0)) expect(ring.score).toBeLessThan(0.2);
    const ranks = testCases().map((c) => c.risk.rank).sort((a, b) => a - b);
    expect(ranks).toEqual(ranks.map((_, i) => i + 1));
  });
});

describe("reference screener and law search", () => {
  it("sends name collisions to review with a date of birth mismatch", () => {
    const collisions = cases.filter((c) => c.truth.trap === "name_collision");
    expect(collisions.length).toBeGreaterThan(0);
    for (const c of collisions) {
      expect(c.screening.decision).toBe("review");
      expect(c.screening.matches[0].reasons.dobMatch).toBe(false);
    }
  });

  it("clears everyone else except the one confirmed hit", () => {
    const others = cases.filter((c) => c.truth.trap !== "name_collision");
    const hits = others.filter((c) => c.screening.decision !== "clear");
    expect(hits.map((c) => c.payeeName)).toEqual(["Quillfeather Auto Holdings Ltd"]);
    expect(hits[0].screening.decision).toBe("hit");
  });

  it("hits on an exact entry and clears a nonsense name", () => {
    const screen = makeReferenceScreener(sanctions);
    const entry = sanctions.entries.find((e) => e.id === "UK:FIXTURE-006");
    expect(entry).toBeDefined();
    const exact = screen({ name: entry?.primaryName ?? "", dobYear: entry?.dobYears[0], country: entry?.countries[0] });
    expect(exact.decision).toBe("hit");
    expect(exact.matches[0].entryId).toBe("UK:FIXTURE-006");
    expect(screen({ name: "Zzyzx Qwertyuiop" }).decision).toBe("clear");
  });

  it("finds the Fraud Act for a plain-language question", () => {
    const hits = makeReferenceLawSearch(chunks)("dishonestly makes a false representation to make a gain", 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunkId).toContain("2006");
  });
});
