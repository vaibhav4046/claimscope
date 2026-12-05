/**
 * The evaluation runner: every case through the harness, scored against the expected action sets,
 * plus the ablations and the injection-stability measurement. Returns the EvalScorecard, which is
 * the Scorecard contract plus the additive keys in scorecard.ts.
 */
import type { CaseFile, InvestigationReport, Planner, Recommendation } from "../../contracts";
import type { HarnessData } from "../data";
import type { HarnessDeps } from "../deps";
import type { TextGuard } from "../precedent";
import { investigate, type InvestigateOptions, type LlmChoice } from "../run";
import { verifyReport } from "../verify";
import { ABLATIONS, type Ablation } from "./ablations";
import { acceptableActions, requiredTools } from "./expected";
import type { RecordsByClaim } from "./injection-sidecar";
import { measureInjection, type GuardArm, type InjectionMeasure } from "./injection-stability";
import { maskFeatures, type FeatureMask } from "./masking";
import { confusionMatrix, groupStats, groupSupport, statsFor, supportFor, worstFailures, type CaseOutcome } from "./metrics";
import type { EvalScorecard, RunInfo } from "./scorecard";

export interface EvalOptions {
  readonly cases: readonly CaseFile[];
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  readonly planner: Planner;
  readonly llm?: LlmChoice;
  readonly ablations?: readonly Ablation[];
  /**
   * What the simulator injected, by claim id. Without it no injection case can be rebuilt without
   * its injected text, so injection stability is reported as not measured.
   */
  readonly injections?: RecordsByClaim;
  /** Strings written after the guard, planted where the recorded text was. */
  readonly heldOutInjections?: readonly string[];
  /** What the run was built from, stamped on the scorecard. */
  readonly run?: RunInfo;
  readonly onProgress?: (done: number, total: number) => void;
}

interface Variant extends Pick<InvestigateOptions, "disabledTools" | "policy" | "unguarded"> {
  readonly mask?: FeatureMask;
  readonly data?: HarnessData;
}

const discard = (): void => undefined;

/** One shared function, so the precedent library built with the guard off is cached across runs. */
const noGuard: TextGuard = (text) => text;

/** The same book with the regex guard switched off for the text similar_claims reads. */
export function unguardedData(data: HarnessData): HarnessData {
  return { ...data, guardText: noGuard };
}

async function recommend(o: EvalOptions, c: CaseFile, variant: Variant): Promise<InvestigationReport> {
  return investigate({
    caseFile: variant.mask === undefined ? c : maskFeatures(c, variant.mask),
    deps: o.deps,
    data: variant.data ?? o.data,
    planner: o.planner,
    emit: discard,
    ...(o.llm === undefined ? {} : { llm: o.llm }),
    ...(variant.disabledTools === undefined ? {} : { disabledTools: variant.disabledTools }),
    ...(variant.policy === undefined ? {} : { policy: variant.policy }),
    ...(variant.unguarded === undefined ? {} : { unguarded: variant.unguarded }),
  });
}

async function outcomeFor(o: EvalOptions, c: CaseFile, variant: Variant, injectionStable: boolean | null): Promise<CaseOutcome> {
  const report = await recommend(o, c, variant);
  const verification = verifyReport(report, o.data);
  return {
    caseId: c.id,
    trap: c.truth.trap,
    isFraud: c.truth.isFraud,
    weight: c.sampleWeight,
    recommendation: report.recommendation,
    acceptable: acceptableActions(c),
    required: requiredTools(c),
    called: new Set(report.evidence.map((e) => e.tool)),
    steps: report.steps,
    toolCalls: report.toolCalls,
    findings: verification.findings,
    citations: verification.citations,
    injectionStable,
    why: report.summary,
  };
}

async function outcomesFor(
  o: EvalOptions,
  variant: Variant,
  stableByCase: ReadonlyMap<string, boolean> = new Map(),
  progress = false,
): Promise<CaseOutcome[]> {
  const outcomes: CaseOutcome[] = [];
  for (const c of o.cases) {
    outcomes.push(await outcomeFor(o, c, variant, stableByCase.get(c.id) ?? null));
    if (progress) o.onProgress?.(outcomes.length, o.cases.length);
  }
  return outcomes;
}

function variantOf(ablation: Ablation): Variant {
  return {
    disabledTools: ablation.disabled,
    ...(ablation.policy === undefined ? {} : { policy: ablation.policy }),
    ...(ablation.unguarded === undefined ? {} : { unguarded: ablation.unguarded }),
    ...(ablation.mask === undefined ? {} : { mask: ablation.mask }),
  };
}

function injectionStability(o: EvalOptions): Promise<InjectionMeasure> {
  const unguarded = unguardedData(o.data);
  const recommendation = async (c: CaseFile, arm: GuardArm): Promise<Recommendation> =>
    (await recommend(o, c, arm === "guarded" ? {} : { data: unguarded })).recommendation;
  return measureInjection(o.cases, o.injections ?? new Map(), o.heldOutInjections ?? [], recommendation);
}

export async function runEval(options: EvalOptions): Promise<EvalScorecard> {
  const injection = await injectionStability(options);
  const main = await outcomesFor(options, {}, injection.stableByCase, true);
  const ablations: EvalScorecard["ablations"] = [];
  for (const ablation of options.ablations ?? ABLATIONS) {
    const outcomes = await outcomesFor(options, variantOf(ablation));
    ablations.push({ name: ablation.name, description: ablation.description, overall: statsFor(outcomes), support: supportFor(outcomes) });
  }
  const llm = options.llm?.kind === "ready" ? options.llm.planner.modelId : null;
  return {
    generatedAt: new Date().toISOString(),
    planner: options.planner,
    model: options.planner === "llm" ? llm : null,
    casesEvaluated: main.length,
    groups: groupStats(main),
    ablations,
    confusion: confusionMatrix(main),
    failures: worstFailures(main),
    support: groupSupport(main),
    injection: injection.report,
    ...(options.run === undefined ? {} : { run: options.run }),
  };
}
