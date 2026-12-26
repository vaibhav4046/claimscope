/**
 * pnpm eval:llm: the language-model planner on a fixed sample of claims, with a real model.
 *
 *   CLAIMSCOPE_LLM_BASE_URL=http://127.0.0.1:8080/v1 pnpm eval:llm --out ../docs-out.json
 *   pnpm eval:llm --split valid --limit 20      for working on the prompt; report only on test
 *
 * For each claim it records what the model itself recommended, whether the harness accepted the
 * run or fell back to the playbook and why, and what the final report said. Results are written
 * after every claim, so a stopped run keeps what it measured.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { CaseFile, InvestigationReport, Recommendation, TraceEvent } from "../lib/contracts";
import { diskData, type HarnessData } from "../lib/harness/data";
import type { HarnessDeps } from "../lib/harness/deps";
import { acceptableActions } from "../lib/harness/eval/expected";
import { resolveLlm } from "../lib/harness/llm-config";
import { loadRealDeps } from "../lib/harness/real-deps";
import { investigate, type LlmPlanner } from "../lib/harness/run";
import { cohortOf, cohortSample, DEFAULT_MIX } from "../lib/quality/sample";
import { estimate, percentile, type Estimate } from "../lib/quality/stats";

export interface LlmCaseResult {
  readonly caseId: string;
  readonly cohort: string;
  /** The model's own recommendation, or null when it never produced an answer. */
  readonly modelAnswer: Recommendation | null;
  readonly final: Recommendation;
  readonly accepted: boolean;
  /** Why the run fell back, in one word. */
  readonly fallback: "skipped_checks" | "failed_verification" | "error" | null;
  readonly modelAnswerAcceptable: boolean;
  readonly finalAcceptable: boolean;
  readonly playbook: Recommendation;
  readonly toolCalls: number;
  readonly noteShown: boolean;
  readonly noteDropped: boolean;
  readonly ms: number;
}

function fallbackReason(events: readonly TraceEvent[]): LlmCaseResult["fallback"] {
  const lines = events.flatMap((e) => (e.type === "plan" ? [e.rationale] : []));
  if (lines.some((l) => l.includes("did not complete the mandatory checks"))) return "skipped_checks";
  if (lines.some((l) => l.includes("failed verification"))) return "failed_verification";
  return "error";
}

async function runCase(c: CaseFile, data: HarnessData, deps: HarnessDeps, inner: LlmPlanner): Promise<LlmCaseResult> {
  let proposed: InvestigationReport | undefined;
  const planner: LlmPlanner = {
    modelId: inner.modelId,
    run: async (inv) => (proposed = await inner.run(inv)),
  };
  const events: TraceEvent[] = [];
  const started = performance.now();
  const report = await investigate({ caseFile: c, data, deps, planner: "llm", llm: { kind: "ready", planner }, emit: (e) => events.push(e) });
  const ms = performance.now() - started;
  const playbook = await investigate({ caseFile: c, data, deps, planner: "playbook", emit: () => undefined });
  const acceptable = acceptableActions(c);
  const accepted = report.planner === "llm";
  return {
    caseId: c.id,
    cohort: cohortOf(c),
    modelAnswer: proposed?.recommendation ?? null,
    final: report.recommendation,
    accepted,
    fallback: accepted ? null : fallbackReason(events),
    modelAnswerAcceptable: proposed !== undefined && acceptable.includes(proposed.recommendation),
    finalAcceptable: acceptable.includes(report.recommendation),
    playbook: playbook.recommendation,
    toolCalls: events.filter((e) => e.type === "tool_call").length,
    noteShown: accepted && report.limits.some((l) => l.startsWith("Model note")),
    noteDropped: events.some((e) => e.type === "guardrail" && e.detail.startsWith("the model note was dropped")),
    ms,
  };
}

function summary(results: readonly LlmCaseResult[]) {
  const rate = (value: (r: LlmCaseResult) => boolean): Estimate => estimate(results.map((r) => ({ value: value(r) ? 1 : 0 })));
  const times = results.map((r) => r.ms);
  return {
    cases: results.length,
    accepted: rate((r) => r.accepted),
    modelAnswerAcceptable: rate((r) => r.modelAnswerAcceptable),
    finalAcceptable: rate((r) => r.finalAcceptable),
    playbookAcceptableSame: rate((r) => r.final === r.playbook),
    modelAgreesWithPlaybook: rate((r) => r.modelAnswer === r.playbook),
    fallbacks: {
      skipped_checks: results.filter((r) => r.fallback === "skipped_checks").length,
      failed_verification: results.filter((r) => r.fallback === "failed_verification").length,
      error: results.filter((r) => r.fallback === "error").length,
    },
    notesShown: results.filter((r) => r.noteShown).length,
    notesDropped: results.filter((r) => r.noteDropped).length,
    meanToolCalls: results.reduce((sum, r) => sum + r.toolCalls, 0) / Math.max(1, results.length),
    latencyMs: { p50: percentile(times, 0.5), p95: percentile(times, 0.95) },
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { split: { type: "string", default: "test" }, limit: { type: "string" }, out: { type: "string", default: "evals/llm_report.json" } },
  });
  const llm = await resolveLlm();
  if (llm.kind === "unavailable") throw new Error(llm.reason);
  const data = diskData();
  const deps = await loadRealDeps();
  const sample = cohortSample(data.cases.filter((c) => c.split === values.split), DEFAULT_MIX, "llm-v1");
  const chosen = values.limit === undefined ? sample : sample.slice(0, Number(values.limit));
  const results: LlmCaseResult[] = [];
  for (const c of chosen) {
    results.push(await runCase(c, data, deps, llm.planner));
    const report = { generatedAt: new Date().toISOString(), model: llm.planner.modelId, split: values.split, planned: chosen.length, summary: summary(results), results };
    writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    const last = results[results.length - 1];
    console.log(`${results.length}/${chosen.length} ${last.caseId} ${last.cohort} model=${last.modelAnswer} final=${last.final} fallback=${last.fallback} ${(last.ms / 1000).toFixed(1)}s`);
  }
  console.log(JSON.stringify(summary(results), null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
