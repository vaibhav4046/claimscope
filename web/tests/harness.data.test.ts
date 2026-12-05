import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  clearDataCache, DataError, dataDir, getAmlMetrics, getCase, getCases, getLawChunks, getLawMetrics, getLive, getManifest,
  getModelBundle, getModelMetrics, getRing, getRings, getStats19, listCases,
} from "../lib/data";
import { diskData } from "../lib/harness/data";
import { FIXTURE_DIR } from "./fixtures/harness-support";

const previous = process.env.CLAIMSCOPE_DATA_DIR;

beforeAll(() => {
  process.env.CLAIMSCOPE_DATA_DIR = FIXTURE_DIR;
  clearDataCache();
});

afterAll(() => {
  if (previous === undefined) delete process.env.CLAIMSCOPE_DATA_DIR;
  else process.env.CLAIMSCOPE_DATA_DIR = previous;
  clearDataCache();
});

describe("data layer", () => {
  it("reads the directory named by CLAIMSCOPE_DATA_DIR", () => {
    expect(dataDir()).toBe(FIXTURE_DIR);
  });

  it("loads every artifact with its contract schema", () => {
    expect(getRings().length).toBeGreaterThanOrEqual(6);
    expect(getLawChunks().length).toBeGreaterThan(0);
    expect(getModelBundle().trees.length).toBeGreaterThan(0);
    for (const loader of [getModelMetrics, getAmlMetrics, getLawMetrics, getStats19, getLive, getManifest]) {
      expect(loader()).toBeTruthy();
    }
  });

  it("finds a case by id and returns undefined for an unknown id", () => {
    const first = listCases({ sort: "id", order: "asc", limit: 1 }).items[0];
    expect(getCase(first.id)?.id).toBe(first.id);
    expect(getCase("CLM-999999")).toBeUndefined();
  });

  it("filters, sorts and pages the case list", () => {
    const test = listCases({ split: "test", limit: 200 });
    expect(test.items.every((c) => c.split === "test")).toBe(true);
    expect(test.total).toBe(test.items.length);

    const byRisk = listCases({ sort: "risk", order: "desc", limit: 10 }).items;
    expect(byRisk.map((c) => c.probability)).toEqual([...byRisk.map((c) => c.probability)].sort((a, b) => b - a));

    const injection = listCases({ trap: "prompt_injection", limit: 200 });
    expect(injection.total).toBeGreaterThan(0);

    const rung = listCases({ ringOnly: true, limit: 200 });
    expect(rung.items.every((c) => c.ringId !== null)).toBe(true);

    const page = listCases({ sort: "id", order: "asc", offset: 2, limit: 3 });
    expect(page.items).toHaveLength(3);
    expect(page.items[0].id).toBe(listCases({ sort: "id", order: "asc", limit: 5 }).items[2].id);
  });

  it("does not expose ground truth in a case summary", () => {
    const summary = listCases({ limit: 1 }).items[0];
    expect(Object.keys(summary)).not.toContain("truth");
    expect(Object.keys(summary)).not.toContain("narrative");
  });

  it("resolves a ring by id", () => {
    const ring = getRings()[0];
    expect(getRing(ring.id)?.id).toBe(ring.id);
    expect(getRing("RING-NOPE")).toBeUndefined();
  });
});

describe("indexed lookups", () => {
  it("serves the harness cases and rings through the loaders' id indexes", () => {
    const book = diskData();
    for (const c of getCases().slice(0, 50)) expect(book.getCase(c.id)).toBe(c);
    for (const ring of getRings()) expect(book.getRing(ring.id)).toBe(ring);
    expect(book.getCase("CLM-999999")).toBeUndefined();
    expect(book.getRing("RING-NOPE")).toBeUndefined();
  });

  it("rebuilds an index when its artifact is reloaded, so a changed file is never served stale", () => {
    const caseId = getCases()[0].id;
    const ringId = getRings()[0].id;
    const [caseBefore, ringBefore] = [getCase(caseId), getRing(ringId)];
    clearDataCache();
    expect(getCase(caseId)).toEqual(caseBefore);
    expect(getCase(caseId)).not.toBe(caseBefore);
    expect(getRing(ringId)).toEqual(ringBefore);
    expect(getRing(ringId)).not.toBe(ringBefore);
  });
});

describe("data layer errors", () => {
  let empty: string;
  beforeAll(() => {
    empty = mkdtempSync(join(tmpdir(), "claimscope-data-"));
  });
  afterAll(() => {
    process.env.CLAIMSCOPE_DATA_DIR = FIXTURE_DIR;
    clearDataCache();
    rmSync(empty, { recursive: true, force: true });
  });

  it("names the missing file and where it expected it", () => {
    process.env.CLAIMSCOPE_DATA_DIR = empty;
    clearDataCache();
    expect(() => getRings()).toThrowError(DataError);
    expect(() => getRings()).toThrowError(/Missing data artifact rings\.json: expected it at .*rings\.json/);
  });

  it("names a file that is not valid JSON", () => {
    process.env.CLAIMSCOPE_DATA_DIR = empty;
    writeFileSync(join(empty, "live.json"), "{not json", "utf8");
    clearDataCache();
    expect(() => getLive()).toThrowError(/live\.json .* is not valid JSON/);
  });

  it("names a file that does not match its contract", () => {
    process.env.CLAIMSCOPE_DATA_DIR = empty;
    writeFileSync(join(empty, "manifest.json"), JSON.stringify({ nope: true }), "utf8");
    clearDataCache();
    expect(() => getManifest()).toThrowError(/manifest\.json .* does not match its contract/);
  });
});
