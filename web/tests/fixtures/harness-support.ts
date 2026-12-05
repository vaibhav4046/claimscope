/**
 * Shared setup for the harness tests: the fixture data directory loaded once into the in-memory
 * HarnessData and the reference deps, and a helper that runs an investigation and keeps the trace.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CaseFile, LawChunk, Ring, Stats19Summary, type InvestigationReport, type TraceEvent } from "../../lib/contracts";
import { memoryData, type HarnessData } from "../../lib/harness/data";
import type { HarnessDeps } from "../../lib/harness/deps";
import { investigate, type InvestigateOptions } from "../../lib/harness/run";
import { loadReferenceDeps } from "./reference-deps";

export const FIXTURE_DIR = fileURLToPath(new URL("./data", import.meta.url));

export interface Fixtures {
  readonly data: HarnessData;
  readonly deps: HarnessDeps;
  readonly cases: readonly CaseFile[];
}

let cached: Fixtures | undefined;

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, file), "utf8"));
}

export function loadFixtures(): Fixtures {
  if (cached !== undefined) return cached;
  const cases = CaseFile.array().parse(readJson("cases.json"));
  const data = memoryData({
    cases,
    rings: Ring.array().parse(readJson("rings.json")),
    stats19: Stats19Summary.parse(readJson("stats19_summary.json")),
    lawChunks: LawChunk.array().parse(readJson("law_chunks.json")),
  });
  cached = { data, deps: loadReferenceDeps(FIXTURE_DIR), cases };
  return cached;
}

export function caseById(id: string): CaseFile {
  const found = loadFixtures().cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`fixture case ${id} does not exist`);
  return found;
}

export interface TracedRun {
  readonly report: InvestigationReport;
  readonly events: readonly TraceEvent[];
}

type RunExtras = Partial<Omit<InvestigateOptions, "caseFile" | "deps" | "data" | "emit" | "planner">> & {
  readonly planner?: InvestigateOptions["planner"];
  readonly deps?: HarnessDeps;
};

/** Run one investigation against the fixtures and keep every trace event. */
export async function runTraced(caseFile: CaseFile, extras: RunExtras = {}): Promise<TracedRun> {
  const fixtures = loadFixtures();
  const events: TraceEvent[] = [];
  const { planner = "playbook", deps = fixtures.deps, ...rest } = extras;
  const report = await investigate({ ...rest, caseFile, deps, data: fixtures.data, planner, emit: (e) => events.push(e) });
  return { report, events };
}

/** The first case matching a predicate, so a test names the property it needs, not an id. */
export function findCase(predicate: (c: CaseFile) => boolean, label: string): CaseFile {
  const found = loadFixtures().cases.find(predicate);
  if (found === undefined) throw new Error(`no fixture case: ${label}`);
  return found;
}
