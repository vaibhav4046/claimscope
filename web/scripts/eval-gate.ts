/**
 * pnpm eval:gate: measure decisions, statute retrieval, abstention and report faithfulness on the
 * committed artifacts, compare each with a plain baseline, and fail when a metric drops under its
 * floor in evals/floors.json.
 *
 *   pnpm eval:gate                    measure and check (what CI runs)
 *   pnpm eval:gate --write            also write data/quality.json, which the Evals page shows
 *   pnpm eval:gate --update-floors    reset the floors to this run (review the diff before committing)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { CaseFile, InvestigationReport } from "../lib/contracts";
import { dataDir } from "../lib/data";
import { diskData, type HarnessData } from "../lib/harness/data";
import type { HarnessDeps } from "../lib/harness/deps";
import { ABLATIONS } from "../lib/harness/eval/ablations";
import { acceptableActions } from "../lib/harness/eval/expected";
import { loadRealDeps } from "../lib/harness/real-deps";
import { investigate, type InvestigateOptions } from "../lib/harness/run";
import { loadLaw } from "../lib/law";
import { measureFaithfulness } from "../lib/quality/faithfulness";
import { FeedbackCases, satisfies } from "../lib/quality/feedback-cases";
import { brokenFloors, Floors, floorsFrom, QualityReport, type Decisions } from "../lib/quality/report";
import { baselineRetriever, isHeldOut, LawQuestion, measureRetrieval, shippedRetriever } from "../lib/quality/retrieval";
import { estimate, percentile, type Estimate } from "../lib/quality/stats";

const ROOT = process.cwd();
const FLOORS_PATH = join(ROOT, "evals", "floors.json");
const FEEDBACK_PATH = join(ROOT, "evals", "feedback_cases.json");
const QUESTIONS_PATH = join(ROOT, "..", "pipeline", "eval", "law_questions.json");
const SPLIT = "test";
/** Reports corrupted for the faithfulness measure: enough for stable counts, small enough for CI. */
const FAITHFULNESS_REPORTS = 300;

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

interface Run {
  readonly c: CaseFile;
  readonly report: InvestigationReport;
  readonly ms: number;
}

type Variant = Pick<InvestigateOptions, "disabledTools" | "policy" | "unguarded">;

async function runCase(c: CaseFile, data: HarnessData, deps: HarnessDeps, variant: Variant = {}): Promise<Run> {
  const started = performance.now();
  const report = await investigate({ caseFile: c, data, deps, planner: "playbook", emit: () => undefined, ...variant });
  return { c, report, ms: performance.now() - started };
}

function decisions(runs: readonly Run[]): Decisions {
  const correct = (r: Run): number => (acceptableActions(r.c).includes(r.report.recommendation) ? 1 : 0);
  const referred = (r: Run): boolean => r.report.recommendation === "refer_siu";
  const firm = (r: Run): boolean => referred(r) || r.report.recommendation === "pay";
  const over = (rows: readonly Run[], value: (r: Run) => number): Estimate =>
    estimate(rows.map((r) => ({ value: value(r), weight: r.c.sampleWeight })));
  return {
    accuracy: over(runs, correct),
    referralPrecision: over(runs.filter(referred), (r) => (r.c.truth.isFraud ? 1 : 0)),
    referralRecall: over(runs.filter((r) => r.c.truth.isFraud), (r) => (referred(r) ? 1 : 0)),
    firmShare: over(runs, (r) => (firm(r) ? 1 : 0)),
    firmAccuracy: over(runs.filter(firm), correct),
    honestReferred: over(runs.filter((r) => !r.c.truth.isFraud), (r) => (referred(r) ? 1 : 0)),
  };
}

async function measureHarness(data: HarnessData, deps: HarnessDeps) {
  const cases = data.cases.filter((c) => c.split === SPLIT);
  const baseline = ABLATIONS.find((a) => a.name === "score_only");
  if (baseline === undefined) throw new Error("the score_only ablation is gone; the gate has no baseline");
  const variant: Variant = { disabledTools: baseline.disabled, unguarded: baseline.unguarded, ...(baseline.policy && { policy: baseline.policy }) };
  const system: Run[] = [];
  const plain: Run[] = [];
  for (const c of cases) system.push(await runCase(c, data, deps));
  for (const c of cases) plain.push(await runCase(c, data, deps, variant));
  const times = system.map((r) => r.ms);
  return {
    runs: system,
    summary: {
      split: SPLIT,
      cases: cases.length,
      system: decisions(system),
      baseline: decisions(plain),
      latencyMs: { p50: percentile(times, 0.5), p95: percentile(times, 0.95) },
    },
  };
}

function measureLaw() {
  const corpus = loadLaw(dataDir());
  const questions = LawQuestion.array().parse(readJson(QUESTIONS_PATH));
  const system = shippedRetriever(corpus);
  const baseline = baselineRetriever(corpus.chunks);
  const on = (held: boolean) => {
    const subset = questions.filter((q) => isHeldOut(q.id) === held);
    return { system: measureRetrieval(subset, system), baseline: measureRetrieval(subset, baseline) };
  };
  return { tune: on(false), heldOut: on(true) };
}

async function measureFeedback(data: HarnessData, deps: HarnessDeps) {
  const wanted = FeedbackCases.parse(readJson(FEEDBACK_PATH));
  let satisfied = 0;
  for (const expected of wanted) {
    const c = data.getCase(expected.caseId);
    if (c !== undefined && satisfies((await runCase(c, data, deps)).report, expected)) satisfied += 1;
  }
  return { cases: wanted.length, satisfied };
}

const pct = (e: Estimate): string => `${(e.value * 100).toFixed(1)}% [${(e.low * 100).toFixed(1)}, ${(e.high * 100).toFixed(1)}]`;

function print(report: QualityReport): void {
  const { harness, retrieval, faithfulness, feedback } = report;
  console.log(`\nDecisions, ${harness.split} split, n=${harness.cases} (95% bootstrap interval)`);
  for (const key of Object.keys(harness.system) as Array<keyof Decisions>) {
    console.log(`  ${key.padEnd(20)} harness ${pct(harness.system[key]).padEnd(24)} model band only ${pct(harness.baseline[key])}`);
  }
  console.log(`  latency p50 ${harness.latencyMs.p50.toFixed(1)} ms, p95 ${harness.latencyMs.p95.toFixed(1)} ms`);
  for (const [name, split] of Object.entries(retrieval)) {
    console.log(`\nStatute search, ${name}, ${split.system.answerable} answerable and ${split.system.outOfScope} out of scope`);
    for (const key of ["recallAt1", "recallAt5", "mrr", "ndcgAt5", "rejectedOutOfScope", "answeredAnswerable"] as const) {
      console.log(`  ${key.padEnd(20)} shipped ${pct(split.system[key]).padEnd(24)} plain BM25 ${pct(split.baseline[key])}`);
    }
    console.log(`  latency p50 ${split.system.latencyMs.p50.toFixed(1)} ms, p95 ${split.system.latencyMs.p95.toFixed(1)} ms`);
  }
  console.log(`\nFaithfulness, ${faithfulness.reports} reports: false alarms verifier ${faithfulness.verifierFalseAlarms}, existence check ${faithfulness.baselineFalseAlarms}`);
  for (const row of faithfulness.rows) {
    console.log(`  ${row.mutation.padEnd(24)} n=${String(row.reports).padStart(3)}  verifier ${row.verifierCaught}  existence check ${row.baselineCaught}`);
  }
  console.log(`\nReviewed corrections satisfied: ${feedback.satisfied} of ${feedback.cases}`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { write: { type: "boolean", default: false }, "update-floors": { type: "boolean", default: false } } });
  const data = diskData();
  const deps = await loadRealDeps();
  const harness = await measureHarness(data, deps);
  const report = QualityReport.parse({
    generatedAt: new Date().toISOString(),
    harness: harness.summary,
    retrieval: measureLaw(),
    faithfulness: measureFaithfulness(
      harness.runs.slice(0, FAITHFULNESS_REPORTS).map((r) => r.report),
      data.lawChunk,
    ),
    feedback: await measureFeedback(data, deps),
  });
  print(report);
  if (values.write) writeFileSync(join(dataDir(), "quality.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  if (values["update-floors"]) writeFileSync(FLOORS_PATH, `${JSON.stringify(floorsFrom(report), null, 2)}\n`, "utf8");
  const broken = brokenFloors(report, Floors.parse(readJson(FLOORS_PATH)));
  if (broken.length > 0) {
    console.error(`\nEval gate FAILED:\n  ${broken.join("\n  ")}`);
    process.exitCode = 1;
  } else {
    console.log("\nEval gate passed.");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
