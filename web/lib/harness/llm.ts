/**
 * The LLM planner, on AI SDK v7. The model picks which tools to call; every call goes through the
 * Investigation, so the budgets, validation, retry, loop detection and cancellation apply to it.
 *
 * The model does not write the report. Its structured answer is a recommendation and a short note.
 * The report is built by the pure builder from the evidence the tools returned, the recommendation
 * goes in as given so that the verifier can reject any difference from the policy's own decision,
 * and the note is cleaned and shown only as a labelled, unverified line. run.ts verifies the report
 * and falls back to the playbook on any failure.
 *
 * Tool inputs are given to the model as JSON Schema but validated by the executor, not the SDK, so
 * a bad call still reaches the trace and the retry logic instead of dying inside the SDK.
 *
 * A hosted model returns the answer as structured output. Many local servers cannot constrain the
 * output while tools are offered, so there the model is asked for one JSON object as text, which is
 * parsed with the same schema.
 */
import { dynamicTool, generateText, isStepCount, jsonSchema, Output, type LanguageModel, type ToolSet } from "ai";
import { z } from "zod";
import { Recommendation, type InvestigationReport, type ToolName } from "../contracts";
import type { CallResult, Investigation } from "./executor";
import { noteUntrustedText } from "./guardrails";
import { injectionPatterns, removeInjected } from "./injection";
import { instructionsFor, modelView, promptFor } from "./llm-prompt";
import { MODEL_NOTE_MAX, noteLine, plainNote } from "./model-note";
import { log } from "../obs/log";
import { count } from "../obs/metrics";
import { decide } from "./policy";
import { buildReport } from "./report";
import type { LlmPlanner } from "./run";
import { assess } from "./signals";
import { TOOL_LIST } from "./tools";
import { statementIssues } from "./verify";

const REQUEST_TIMEOUT_MS = 60_000;
/** Model steps allowed beyond the step budget, so the model can still write its answer. */
const ANSWER_STEPS = 2;
const PLAN_TEXT_MAX = 300;
/** Per model request. With the step budget this bounds the tokens one investigation can buy. */
export const MAX_OUTPUT_TOKENS = 800;
/** The schema accepts a longer note than is shown, so an over-long note is cut, not a failed run. */
const NOTE_INPUT_MAX = 1000;

const LLM_LIMIT =
  "The recommendation, findings, next steps and citations are built by the harness from the evidence and held to its policy; the language model chose which checks to run and wrote only the model note.";

/** The model's structured final answer. Only the recommendation is acted on, and only if the policy agrees. */
export const LlmAnswer = z.object({
  recommendation: Recommendation,
  /** May be empty. Shown to the reader as an unverified note, never as a finding. */
  note: z.string().max(NOTE_INPUT_MAX),
});
export type LlmAnswer = z.infer<typeof LlmAnswer>;

export interface PlannerSettings {
  /** "schema" asks the provider for structured output; "text" parses a JSON object from the reply. */
  readonly answer?: "schema" | "text";
  readonly timeoutMs?: number;
  readonly maxOutputTokens?: number;
  readonly providerOptions?: Parameters<typeof generateText>[0]["providerOptions"];
}

export const TEXT_ANSWER_RULE =
  `When you have finished, reply with one JSON object and nothing else: {"recommendation": "pay" | "request_info" | "refer_siu" | "escalate_human", "note": "at most ${MODEL_NOTE_MAX} characters"}.`;

/** The last JSON object in the reply that is a valid answer. Reasoning blocks are ignored. */
export function answerFromText(text: string): LlmAnswer {
  const body = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const end = body.lastIndexOf("}");
  for (let start = body.lastIndexOf("{", end); start !== -1; start = body.lastIndexOf("{", start - 1)) {
    try {
      const parsed = LlmAnswer.safeParse(JSON.parse(body.slice(start, end + 1)));
      if (parsed.success) return parsed.data;
    } catch {
      // Not an object yet: widen to the next opening brace.
    }
    if (start === 0) break;
  }
  throw new Error("the model did not reply with a valid JSON answer");
}

function resultForModel(tool: ToolName, result: CallResult): unknown {
  if (result.ok) return { evidenceId: result.evidenceId, summary: result.summary, result: modelView(result.output, tool) };
  return { error: result.error, reason: result.reason, ...(result.evidenceId === undefined ? {} : { reuseEvidenceId: result.evidenceId }) };
}

type JsonSchemaInput = Parameters<typeof jsonSchema>[0];

/** The model sees the zod schema as JSON Schema; the executor does the actual validation. */
function schemaFor(schema: z.ZodType): JsonSchemaInput {
  return z.toJSONSchema(schema, { io: "input" }) as JsonSchemaInput;
}

/** One tool call for the model. After the case loads, the trace says what claim text was found and how it is handled. */
async function runTool(inv: Investigation, tool: ToolName, input: unknown): Promise<unknown> {
  const result = await inv.call(tool, input);
  if (tool === "get_case" && result.ok) noteUntrustedText(inv);
  return resultForModel(tool, result);
}

function toolsFor(inv: Investigation): ToolSet {
  const entries = TOOL_LIST.filter((tool) => inv.isEnabled(tool.name)).map((tool) => [
    tool.name,
    dynamicTool({
      description: tool.description,
      inputSchema: jsonSchema(schemaFor(tool.input)),
      execute: (input) => runTool(inv, tool.name, input),
    }),
  ]);
  return Object.fromEntries(entries);
}

/**
 * Model-written text with instruction-like sentences removed. The text is only ever displayed, so
 * nothing in it can run a tool; removing it keeps forged calls and directives out of the report.
 */
function scrub(inv: Investigation, text: string): string {
  if (injectionPatterns(text).length === 0) return text;
  inv.guardrail("injection_pattern", "warn", "instruction-like wording in the model's text was removed and ignored");
  return removeInjected(text);
}

/**
 * The model's note as at most one report line: plain text, scrubbed, and dropped when it states a
 * number, date or id that the evidence does not contain (a tripwire; the label says unverified).
 */
function noteLines(inv: Investigation, raw: string): string[] {
  const text = scrub(inv, plainNote(raw));
  if (text === "") return [];
  const problems = statementIssues("the note", text, inv.evidence, { caseId: inv.caseFile.id, evidence: inv.evidence });
  if (problems.length > 0) {
    inv.guardrail("evidence_grounding", "warn", `the model note was dropped: ${problems[0]}`);
    return [];
  }
  return [noteLine(text)];
}

function reportFrom(inv: Investigation, answer: LlmAnswer, modelId: string): InvestigationReport {
  // The model's recommendation goes in as given, so a difference from the policy is visible to the verifier.
  const decision = { ...decide(assess(inv.evidence)), recommendation: answer.recommendation };
  return buildReport({
    caseId: inv.caseFile.id,
    planner: "llm",
    model: modelId,
    decision,
    evidence: inv.evidence,
    steps: inv.steps,
    toolCalls: inv.toolCalls,
    notes: [LLM_LIMIT, ...noteLines(inv, answer.note)],
  });
}

/** Plan text the model wrote alongside a step, shortened and scrubbed, for the trace. */
function planText(inv: Investigation, text: string): string | undefined {
  const trimmed = scrub(inv, text).trim();
  if (trimmed === "") return undefined;
  return trimmed.length > PLAN_TEXT_MAX ? `${trimmed.slice(0, PLAN_TEXT_MAX)}...` : trimmed;
}

async function runModel(inv: Investigation, model: LanguageModel, modelId: string, settings: PlannerSettings): Promise<InvestigationReport> {
  const structured = (settings.answer ?? "schema") === "schema";
  inv.beginPhase();
  const caseId = inv.caseFile.id;
  const result = await generateText({
    model,
    instructions: structured ? instructionsFor(caseId) : `${instructionsFor(caseId)}\n\n${TEXT_ANSWER_RULE}`,
    prompt: promptFor(caseId),
    tools: toolsFor(inv),
    ...(structured ? { output: Output.object({ schema: LlmAnswer }) } : {}),
    ...(settings.providerOptions === undefined ? {} : { providerOptions: settings.providerOptions }),
    stopWhen: isStepCount(inv.stepBudget + ANSWER_STEPS),
    maxRetries: 1,
    maxOutputTokens: settings.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
    // The timeout and the caller's cancellation both stop the request and any step after it.
    abortSignal: AbortSignal.any([AbortSignal.timeout(settings.timeoutMs ?? REQUEST_TIMEOUT_MS), ...(inv.signal === undefined ? [] : [inv.signal])]),
    // When the step budget is spent, withdraw the tools so the model has to answer.
    prepareStep: () => (inv.step() ? undefined : { activeTools: [] }),
    onStepEnd: (step) => {
      const text = planText(inv, step.text);
      if (text !== undefined) inv.annotate(text);
    },
  });
  const { inputTokens = 0, outputTokens = 0 } = result.totalUsage;
  count("claimscope_llm_tokens_total", { kind: "input" }, inputTokens);
  count("claimscope_llm_tokens_total", { kind: "output" }, outputTokens);
  log("info", "llm_usage", { case_id: caseId, model: modelId, input_tokens: inputTokens, output_tokens: outputTokens, steps: result.steps.length });
  const answer = structured ? LlmAnswer.parse((result as { output: unknown }).output) : answerFromText(result.text);
  return reportFrom(inv, answer, modelId);
}

/** Wrap a language model as a planner. */
export function plannerFor(model: LanguageModel, modelId: string, settings: PlannerSettings = {}): LlmPlanner {
  return { modelId, run: (inv) => runModel(inv, model, modelId, settings) };
}
