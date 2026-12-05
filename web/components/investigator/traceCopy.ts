import type { GuardrailName, ToolName } from "@/lib/contracts";
import { plural } from "@/lib/format";
import { PLANNER_LABELS, RECOMMENDATION_LABELS } from "./reportCopy";
import { countToolCalls, plannerFellBack, type ToolRow, type TraceRow, type TraceState } from "./traceState";

/** Plain-English wording for the trace: tool names, guardrail names, input summaries, spoken lines. */

export const TOOL_LABELS: Record<ToolName, string> = {
  get_case: "Read the case file",
  score_claim: "Score the claim",
  run_scenarios: "Run the fraud scenarios",
  ring_report: "Check the linked ring",
  verify_collision: "Look up the collision in STATS19",
  plausibility: "Check injuries against occupants",
  screen_payee: "Screen the payee against sanctions lists",
  similar_claims: "Find labelled precedents",
  search_law: "Search the statute corpus",
  draft_referral: "Draft a referral note",
  request_human_review: "Ask a person to review",
};

export const GUARDRAIL_LABELS: Record<GuardrailName, string> = {
  untrusted_text_isolated: "Untrusted text kept as quoted data",
  injection_pattern: "Instruction-like text check",
  evidence_grounding: "Numeric grounding of findings",
  citation_exists: "Law citations exist in the corpus",
  action_policy: "Recommendation within policy",
  budget: "Step and tool budget",
  loop_detection: "Repeated call check",
};

export const OUTCOME_WORDS = { pass: "Pass", warn: "Warn", block: "Block" } as const;

const MAX_SUMMARY = 90;
const MAX_VALUE = 28;

function summariseValue(value: unknown): string {
  if (typeof value === "string") return value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}...` : value;
  if (Array.isArray(value)) return `[${plural(value.length, "item")}]`;
  if (value !== null && typeof value === "object") return `{${plural(Object.keys(value).length, "key")}}`;
  return String(value);
}

/** One line for a tool input, as key=value pairs. The full JSON sits behind a disclosure. */
export function summariseInput(input: unknown): string {
  if (input === null || input === undefined) return "no input";
  if (typeof input !== "object" || Array.isArray(input)) return summariseValue(input);
  const text = Object.entries(input)
    .map(([key, value]) => `${key}=${summariseValue(value)}`)
    .join(", ");
  if (text.length === 0) return "no input";
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY)}...` : text;
}

export interface TextSegment {
  text: string;
  flagged: boolean;
}

const QUOTED = /(["“])([^"“”]+)(["”])/g;

/**
 * Splits a guardrail detail into plain text and quoted spans. The quoted span is the untrusted
 * text the harness flagged, the only thing the highlighter is allowed to mark. The quote marks
 * themselves stay outside the highlight.
 */
export function splitQuoted(detail: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of detail.matchAll(QUOTED)) {
    const innerStart = match.index + 1;
    segments.push({ text: detail.slice(cursor, innerStart), flagged: false });
    segments.push({ text: match[2], flagged: true });
    cursor = innerStart + match[2].length;
  }
  segments.push({ text: detail.slice(cursor), flagged: false });
  return segments.filter((segment) => segment.text.length > 0);
}

function announceTool(row: ToolRow): string {
  const name = row.call ? TOOL_LABELS[row.call.tool] : "A tool result with no recorded call";
  if (!row.result) return `Calling tool: ${name}.`;
  return `${name} ${row.result.ok ? "finished" : "failed"}. ${row.result.summary}`;
}

export function announceRow(row: TraceRow): string {
  if (row.kind === "plan") return `Step ${row.step}, plan. ${row.rationale}`;
  if (row.kind === "guardrail") {
    return `Guardrail, ${GUARDRAIL_LABELS[row.name]}: ${OUTCOME_WORDS[row.outcome]}. ${row.detail}`;
  }
  return announceTool(row);
}

/** The one-line status beside the Run button. */
export function statusLine(state: TraceState): string {
  const calls = countToolCalls(state.rows);
  switch (state.status) {
    case "idle":
      return "Ready. Nothing has run for this case yet.";
    case "running":
      return `Investigating: ${plural(calls, "tool call")} so far.`;
    case "done":
      return state.report
        ? `Finished: ${plural(state.report.steps, "step")} and ${plural(state.report.toolCalls, "tool call")}.`
        : "Finished.";
    case "failed":
      return "Stopped with an error.";
    case "cancelled":
      return `Stopped by you after ${plural(calls, "tool call")}.`;
  }
}

/** Every spoken line for the live region, oldest first, so new lines are additions to the list. */
export function announcements(state: TraceState): string[] {
  if (state.status === "idle") return [];
  const lines = ["Investigation started."];
  if (plannerFellBack(state) && state.plannerUsed) {
    lines.push(`The ${PLANNER_LABELS[state.plannerUsed]} planner ran instead of the ${PLANNER_LABELS[state.plannerRequested]} planner.`);
  }
  lines.push(...state.rows.map(announceRow));
  if (state.report) lines.push(`Investigation finished. ${RECOMMENDATION_LABELS[state.report.recommendation]}.`);
  if (state.status === "failed") lines.push(`Investigation stopped with an error. ${state.error ?? ""}`.trim());
  if (state.status === "cancelled") lines.push("Investigation cancelled. No report was filed.");
  return lines;
}
