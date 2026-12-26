import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AmlMetrics,
  CaseFile,
  LawChunk,
  LawIndex,
  LawMetrics,
  Live,
  Manifest,
  ModelBundle,
  ModelMetrics,
  Ring,
  SanctionsIndex,
  Scorecard,
  Stats19Summary,
} from "@/lib/contracts";
import { QualityReport } from "@/lib/quality/report";

const DATA_DIR = join(__dirname, "..", "data");
const REQUIRED = process.env.REQUIRE_ARTIFACTS === "1";

const ARTIFACTS: ReadonlyArray<readonly [string, z.ZodType]> = [
  ["cases.json", z.array(CaseFile)],
  ["rings.json", z.array(Ring)],
  ["model.json", ModelBundle],
  ["metrics_model.json", ModelMetrics],
  ["metrics_aml.json", AmlMetrics],
  ["metrics_law.json", LawMetrics],
  ["stats19_summary.json", Stats19Summary],
  ["live.json", Live],
  ["manifest.json", Manifest],
  ["sanctions_index.json", SanctionsIndex],
  ["law_chunks.json", z.array(LawChunk)],
  ["law_index.json", LawIndex],
  ["scorecard.json", Scorecard],
  ["quality.json", QualityReport],
];

function readArtifact(name: string): unknown {
  return JSON.parse(readFileSync(join(DATA_DIR, name), "utf8"));
}

describe("artifact contracts", () => {
  for (const [name, schema] of ARTIFACTS) {
    const present = existsSync(join(DATA_DIR, name));
    it.skipIf(!present && !REQUIRED)(`${name} matches its schema`, () => {
      expect(present, `${name} is missing`).toBe(true);
      const result = schema.safeParse(readArtifact(name));
      expect(result.success ? "ok" : z.prettifyError(result.error)).toBe("ok");
    });
  }
});

describe("cross-artifact consistency", () => {
  const have = (...names: string[]) => names.every((n) => existsSync(join(DATA_DIR, n)));

  it.skipIf(!have("cases.json", "model.json"))("case feature keys equal model feature names", () => {
    const cases = z.array(CaseFile).parse(readArtifact("cases.json"));
    const model = ModelBundle.parse(readArtifact("model.json"));
    const expected = model.features.map((f) => f.name).sort();
    for (const c of cases) {
      expect(Object.keys(c.features).sort(), c.id).toEqual(expected);
    }
  });

  it.skipIf(!have("cases.json", "rings.json"))("rings and cases reference each other", () => {
    const cases = z.array(CaseFile).parse(readArtifact("cases.json"));
    const rings = z.array(Ring).parse(readArtifact("rings.json"));
    const caseIds = new Set(cases.map((c) => c.id));
    const ringIds = new Set(rings.map((r) => r.id));
    for (const c of cases) {
      if (c.ringId !== null) expect(ringIds.has(c.ringId), `${c.id} -> ${c.ringId}`).toBe(true);
    }
    for (const r of rings) {
      for (const id of r.claimIds) expect(caseIds.has(id), `${r.id} -> ${id}`).toBe(true);
    }
  });

  it.skipIf(!have("law_chunks.json", "law_index.json"))("law index matches chunk count", () => {
    const chunks = z.array(LawChunk).parse(readArtifact("law_chunks.json"));
    const index = LawIndex.parse(readArtifact("law_index.json"));
    expect(index.docCount).toBe(chunks.length);
    expect(index.docLengths.length).toBe(chunks.length);
  });
});
