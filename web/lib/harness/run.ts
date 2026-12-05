/**
 * investigate(): one investigation from start event to final event.
 *
 * planner "playbook" runs the deterministic playbook. planner "llm" tries the language model first
 * and falls back to the playbook, with a trace line saying so and a limit in the report, when the
 * model is unavailable, errors, skips a mandatory check, or answers something the verifier rejects
 * (above all a recommendation that differs from the policy decision for the evidence it gathered).
 * Whatever happens the run ends with a verified report; the last resort is a safe escalate_human
 * report.
 */
import type { CaseFile, InvestigationReport, Planner, ToolName, TraceEvent } from "../contracts";
import type { HarnessData } from "./data";
import type { HarnessDeps } from "./deps";
import { Investigation, type Limits } from "./executor";
import { noteVerification } from "./guardrails";
import { missingMandatory } from "./mandatory";
import type { Decision } from "./policy";
import { runPlaybook } from "./playbook";
import { buildReport } from "./report";
import { verifyReport, type Verification } from "./verify";
import { assess, type Assessment } from "./signals";

/** A language-model planner. run() may throw; the caller turns any failure into a fallback. */
export interface LlmPlanner {
  readonly modelId: string;
  run(inv: Investigation): Promise<InvestigationReport>;
}

export type LlmChoice =
  | { readonly kind: "ready"; readonly planner: LlmPlanner }
  | { readonly kind: "unavailable"; readonly reason: string };

export interface InvestigateOptions {
  readonly caseFile: CaseFile;
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  readonly planner: Planner;
  readonly emit: (event: TraceEvent) => void;
  readonly llm?: LlmChoice;
  readonly limits?: Partial<Limits>;
  readonly disabledTools?: ReadonlySet<ToolName>;
  readonly policy?: (a: Assessment) => Decision;
  /**
   * Trace the verifier's verdict but return the report even when it fails. Only the evals use
   * this, to measure a baseline that has no guardrails; the product never sets it.
   */
  readonly unguarded?: boolean;
  /** Cancels the run (the client disconnected): the model request stops and no further step starts. */
  readonly signal?: AbortSignal;
  readonly now?: () => number;
}

/**
 * What a failure looks like in the trace, which the client sees: the error's class and HTTP status
 * only. Provider messages can carry account details and file paths, so they go to the server log.
 */
function describeFailure(error: unknown): string {
  console.error("investigate: a planner step failed", error);
  if (!(error instanceof Error)) return "an unknown error";
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? `${error.name}, HTTP ${status}` : error.name;
}

function verificationNote(verification: Verification): string {
  const first = verification.issues[0]?.message ?? "unknown issue";
  return `${verification.issues.length} issue(s), first: ${first}`;
}

/** The report of last resort: escalate to a person and say why. */
function safeFallback(inv: Investigation, why: string): InvestigationReport {
  const decision: Decision = { recommendation: "escalate_human", rule: 0, reasons: ["the investigation could not be completed safely"] };
  return buildReport({
    caseId: inv.caseFile.id,
    planner: "playbook",
    model: null,
    decision,
    evidence: inv.evidence,
    steps: inv.steps,
    toolCalls: inv.toolCalls,
    notes: [`Safe fallback: ${why}.`],
  });
}

/**
 * A model that skipped a mandatory check cannot be trusted with the decision: the policy would be
 * applied to evidence the model chose to leave out (for example no payee screening).
 */
function skippedChecks(inv: Investigation): string | undefined {
  const missing = missingMandatory(inv.caseFile, assess(inv.evidence), (tool) => inv.isEnabled(tool));
  if (missing.length === 0) return undefined;
  const why = `the model did not complete the mandatory checks (${missing.join(", ")})`;
  inv.guardrail("action_policy", "block", why);
  return why;
}

async function attemptLlm(inv: Investigation, llm: LlmChoice | undefined): Promise<InvestigationReport | string> {
  if (llm === undefined || llm.kind === "unavailable") {
    const reason = llm?.kind === "unavailable" ? llm.reason : "no model is configured";
    inv.annotate(`The LLM planner is unavailable (${reason}). Running the deterministic playbook instead.`);
    return `the LLM planner was unavailable (${reason})`;
  }
  try {
    const report = await llm.planner.run(inv);
    const skipped = skippedChecks(inv);
    if (skipped !== undefined) {
      inv.annotate(`${skipped}. Falling back to the deterministic playbook.`);
      return skipped;
    }
    const verification = verifyReport(report, inv.data);
    noteVerification(inv, verification);
    if (verification.ok) return report;
    const why = `the model's report failed verification (${verificationNote(verification)})`;
    inv.annotate(`${why}. Falling back to the deterministic playbook.`);
    return why;
  } catch (error) {
    const why = `the LLM planner failed (${describeFailure(error)})`;
    inv.annotate(`${why}. Falling back to the deterministic playbook.`);
    return why;
  }
}

async function playbookReport(inv: Investigation, options: InvestigateOptions, notes: readonly string[]): Promise<InvestigationReport> {
  const decision = await runPlaybook(inv, options.policy === undefined ? {} : { policy: options.policy });
  const report = buildReport({
    caseId: inv.caseFile.id,
    planner: "playbook",
    model: null,
    decision,
    evidence: inv.evidence,
    steps: inv.steps,
    toolCalls: inv.toolCalls,
    notes,
  });
  const verification = verifyReport(report, inv.data);
  noteVerification(inv, verification);
  if (verification.ok || options.unguarded === true) return report;
  return safeFallback(inv, `the playbook report failed verification (${verificationNote(verification)})`);
}

export async function investigate(options: InvestigateOptions): Promise<InvestigationReport> {
  const inv = new Investigation({
    caseFile: options.caseFile,
    deps: options.deps,
    data: options.data,
    emit: options.emit,
    ...(options.limits === undefined ? {} : { limits: options.limits }),
    ...(options.disabledTools === undefined ? {} : { disabledTools: options.disabledTools }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  inv.emit({ type: "start", caseId: options.caseFile.id, planner: options.planner, at: inv.elapsed() });
  let report: InvestigationReport;
  try {
    const tried = options.planner === "llm" ? await attemptLlm(inv, options.llm) : undefined;
    report = typeof tried === "object" ? tried : await playbookReport(inv, options, tried === undefined ? [] : [`${tried}; the deterministic playbook produced this report`]);
  } catch (error) {
    inv.guardrail("action_policy", "block", `unexpected error (${describeFailure(error)}); falling back to escalate_human`);
    report = safeFallback(inv, `an unexpected error stopped the investigation (${describeFailure(error)})`);
  }
  inv.emit({ type: "final", report, at: inv.elapsed() });
  return report;
}
