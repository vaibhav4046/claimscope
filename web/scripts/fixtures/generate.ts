/**
 * Orchestrates the whole fixture build: plan, assemble, derive features, build the model,
 * score every case with the reference scorer, then derive rings, metrics and side artifacts.
 * Everything here is pure and deterministic: no clock, no environment, no module-level state.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  AmlMetrics, CaseFile, Live, LawChunk, LawIndex, LawMetrics, Manifest, ModelBundle, ModelMetrics, Ring,
  SanctionsIndex, Stats19Summary,
  type Risk, type ScoreResult,
} from "../../lib/contracts";
import { QualityReport } from "../../lib/quality/report";
import { makeReferenceLawSearch, makeReferenceScorer, makeReferenceScreener } from "../../tests/fixtures/reference-deps";
import { assembleCase } from "./assemble";
import { buildAmlMetrics, buildLawMetrics } from "./aux-metrics";
import { createDraft } from "./draft";
import { deriveFeatures } from "./features";
import { buildLawChunks, buildLawIndex } from "./law";
import { buildModelMetrics } from "./metrics";
import { anomalyScores, buildModel, withConformal } from "./model";
import { buildPlan } from "./plan";
import { buildQuality } from "./quality";
import { buildRings, ringIdFor } from "./rings";
import { buildLive, buildSanctionsIndex } from "./sanctions";
import { buildScenarios } from "./scenarios";
import { FIXED_TIME, SEED, makeRng, pad, round, serialise } from "./rng";
import { buildStats19 } from "./stats19";
import type { CaseBase, Ctx, Features, RingKey } from "./types";

const MAX_CONTRIBUTIONS = 12;

function createContext(): Ctx {
  return { rng: makeRng(SEED), counters: new Map(), parties: new Map(), shared: new Map(), injectionCursor: { next: 0 } };
}

function validated<T>(schema: z.ZodType<T>, value: unknown, name: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${name} does not match its contract:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Ranks 1..n within each split by descending probability, ties broken by id. */
function ranksWithinSplit(cases: readonly CaseBase[], probability: readonly number[]): number[] {
  const ranks = new Array<number>(cases.length).fill(0);
  for (const split of ["train", "valid", "test"] as const) {
    const members = cases.map((c, i) => ({ c, i })).filter(({ c }) => c.split === split);
    members.sort((a, b) => probability[b.i] - probability[a.i] || a.c.id.localeCompare(b.c.id));
    members.forEach(({ i }, position) => { ranks[i] = position + 1; });
  }
  return ranks;
}

/** Share of test-split anomaly scores at or below each case's score. */
function anomalyPercentiles(cases: readonly CaseBase[], rows: readonly Features[]): number[] {
  const scores = anomalyScores(rows);
  const testScores = scores.filter((_, i) => cases[i].split === "test");
  return scores.map((s) => round(testScores.filter((t) => t <= s).length / testScores.length, 4));
}

function buildRisks(cases: readonly CaseBase[], results: readonly ScoreResult[], rows: readonly Features[]): Risk[] {
  const probability = results.map((r) => r.probability);
  const ranks = ranksWithinSplit(cases, probability);
  const anomaly = anomalyPercentiles(cases, rows);
  return results.map((r, i) => ({
    raw: r.raw,
    probability: r.probability,
    band: r.band,
    conformal: r.conformal,
    anomaly: anomaly[i],
    rank: ranks[i],
    expectedLoss: round(r.probability * cases[i].amountClaimed, 2),
    contributions: r.contributions.slice(0, MAX_CONTRIBUTIONS),
  }));
}

/** Fits the hand-built trees on train rows and sets the conformal threshold from the valid split. */
function fitModel(cases: readonly CaseBase[], rows: readonly Features[]): ModelBundle {
  const inSplit = (split: string): number[] => cases.flatMap((c, i) => (c.split === split ? [i] : []));
  const draft = buildModel(inSplit("train").map((i) => rows[i]));
  const scorer = makeReferenceScorer(draft);
  const valid = inSplit("valid");
  return withConformal(draft, valid.map((i) => scorer(rows[i]).probability), valid.map((i) => cases[i].truth.isFraud));
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface Artifact {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly rows: number;
}

function buildManifest(files: Readonly<Record<string, string>>, artifacts: readonly Artifact[]): Manifest {
  return {
    generatedAt: FIXED_TIME,
    sources: artifacts.map((a) => ({
      id: a.id,
      name: a.name,
      url: `https://example.invalid/claimscope-fixtures/${a.file}`,
      retrievedAt: FIXED_TIME,
      sha256: sha256(files[a.file]),
      bytes: Buffer.byteLength(files[a.file]),
      rows: a.rows,
      licence: "Synthetic test fixture, not real data",
      attribution: "synthetic test fixture",
    })),
  };
}

interface Built {
  readonly cases: CaseFile[];
  readonly rings: Ring[];
  readonly model: ModelBundle;
  readonly sanctions: SanctionsIndex;
  readonly chunks: LawChunk[];
}

function build(): Built {
  const ctx = createContext();
  const plan = buildPlan(ctx.rng);
  const sanctions = buildSanctionsIndex();
  const screen = makeReferenceScreener(sanctions);
  const bases = plan.map((spec, i) => assembleCase(createDraft(spec, ctx), `CLM-${pad(i + 1, 6)}`, ctx));
  const ringOf = new Map<string, RingKey>(plan.flatMap((s, i) => (s.ring === null ? [] : [[bases[i].id, s.ring] as const])));
  const rows = deriveFeatures(bases);
  const model = fitModel(bases, rows);
  const results = rows.map(makeReferenceScorer(model));
  const risks = buildRisks(bases, results, rows);
  const cases: CaseFile[] = bases.map((c, i) => {
    const ring = ringOf.get(c.id);
    const asParty = c.payeeName === c.claimant.name && c.claimant.dobYear !== null ? { dobYear: c.claimant.dobYear } : {};
    return {
      ...c,
      features: rows[i],
      risk: risks[i],
      scenarios: buildScenarios(c, rows[i]),
      ringId: ring === undefined ? null : ringIdFor(ring),
      screening: screen({ name: c.payeeName, ...asParty }),
    };
  });
  const probability = new Map(cases.map((c) => [c.id, c.risk.probability]));
  return { cases, rings: buildRings(bases, ringOf, probability), model, sanctions, chunks: buildLawChunks() };
}

/** Returns file name to file text. Calling it twice returns identical strings. */
export function generateFixtures(): Record<string, string> {
  const { cases, rings, model, sanctions, chunks } = build();
  const search = makeReferenceLawSearch(chunks);
  const screen = makeReferenceScreener(sanctions);
  const files: Record<string, string> = {
    "cases.json": serialise(validated(CaseFile.array(), cases, "cases.json")),
    "rings.json": serialise(validated(Ring.array(), rings, "rings.json")),
    "model.json": serialise(validated(ModelBundle, model, "model.json")),
    "metrics_model.json": serialise(validated(ModelMetrics, buildModelMetrics(cases, model), "metrics_model.json"), 2),
    "metrics_aml.json": serialise(validated(AmlMetrics, buildAmlMetrics(sanctions, screen), "metrics_aml.json"), 2),
    "metrics_law.json": serialise(validated(LawMetrics, buildLawMetrics(chunks, search), "metrics_law.json"), 2),
    "stats19_summary.json": serialise(validated(Stats19Summary, buildStats19(), "stats19_summary.json"), 2),
    "live.json": serialise(validated(Live, buildLive(sanctions), "live.json"), 2),
    "sanctions_index.json": serialise(validated(SanctionsIndex, sanctions, "sanctions_index.json")),
    "law_chunks.json": serialise(validated(LawChunk.array(), chunks, "law_chunks.json")),
    "law_index.json": serialise(validated(LawIndex, buildLawIndex(chunks), "law_index.json")),
    "quality.json": serialise(validated(QualityReport, buildQuality(), "quality.json"), 2),
  };
  const manifest = buildManifest(files, [
    { id: "fixture-cases", name: "Synthetic claims (fixture)", file: "cases.json", rows: cases.length },
    { id: "fixture-sanctions", name: "Synthetic sanctions entries (fixture)", file: "sanctions_index.json", rows: sanctions.entries.length },
    { id: "fixture-law", name: "Abridged law excerpts (fixture)", file: "law_chunks.json", rows: chunks.length },
  ]);
  files["manifest.json"] = serialise(validated(Manifest, manifest, "manifest.json"), 2);
  return files;
}
