import type { GuardrailName, InvestigationReport, Planner, ToolName, TraceEvent } from "@/lib/contracts";

/**
 * State of one investigation run, folded from the streamed trace. It is a pure reducer so the
 * merge rules (a result pairs with its call by callId, an orphan result still renders, guardrails
 * keep arrival order) are tested without a browser.
 */

export type TraceStatus = "idle" | "running" | "done" | "failed" | "cancelled";

export interface PlanRow {
  kind: "plan";
  key: string;
  step: number;
  rationale: string;
  at: number;
}

export interface ToolCallPart {
  step: number;
  tool: ToolName;
  input: unknown;
  at: number;
}

export interface ToolResultPart {
  ok: boolean;
  evidenceId: string | null;
  summary: string;
  ms: number;
  at: number;
}

/** A tool call and its result as one row. Either half can be missing: a pending call, or an orphan result. */
export interface ToolRow {
  kind: "tool";
  key: string;
  callId: string;
  call: ToolCallPart | null;
  result: ToolResultPart | null;
}

export interface GuardrailRow {
  kind: "guardrail";
  key: string;
  name: GuardrailName;
  outcome: "pass" | "warn" | "block";
  detail: string;
  at: number;
}

export type TraceRow = PlanRow | ToolRow | GuardrailRow;

export interface TraceState {
  status: TraceStatus;
  plannerRequested: Planner;
  /** Known once the start event arrives. Differs from the request when the LLM planner fell back. */
  plannerUsed: Planner | null;
  rows: readonly TraceRow[];
  report: InvestigationReport | null;
  error: string | null;
}

/** Lifecycle actions raised by the panel itself, not by the server. */
export type RunAction =
  | { type: "begin"; plannerRequested: Planner }
  | { type: "stream_closed" }
  | { type: "failed"; message: string }
  | { type: "cancelled" };

export type TraceAction = TraceEvent | RunAction;

export function initialTraceState(plannerRequested: Planner): TraceState {
  return { status: "idle", plannerRequested, plannerUsed: null, rows: [], report: null, error: null };
}

function withCall(rows: readonly TraceRow[], callId: string, call: ToolCallPart): TraceRow[] {
  const found = rows.some((row) => row.kind === "tool" && row.callId === callId);
  if (!found) return [...rows, { kind: "tool", key: `tool-${callId}`, callId, call, result: null }];
  return rows.map((row) => (row.kind === "tool" && row.callId === callId ? { ...row, call } : row));
}

function withResult(rows: readonly TraceRow[], callId: string, result: ToolResultPart): TraceRow[] {
  const found = rows.some((row) => row.kind === "tool" && row.callId === callId);
  if (!found) return [...rows, { kind: "tool", key: `tool-${callId}`, callId, call: null, result }];
  return rows.map((row) => (row.kind === "tool" && row.callId === callId ? { ...row, result } : row));
}

function applyEvent(state: TraceState, event: TraceEvent): TraceState {
  const { rows } = state;
  switch (event.type) {
    case "start":
      return { ...state, plannerUsed: event.planner };
    case "plan":
      return { ...state, rows: [...rows, { kind: "plan", key: `plan-${rows.length}`, step: event.step, rationale: event.rationale, at: event.at }] };
    case "tool_call":
      return { ...state, rows: withCall(rows, event.callId, { step: event.step, tool: event.tool, input: event.input, at: event.at }) };
    case "tool_result":
      return {
        ...state,
        rows: withResult(rows, event.callId, {
          ok: event.ok,
          evidenceId: event.evidenceId,
          summary: event.summary,
          ms: event.ms,
          at: event.at,
        }),
      };
    case "guardrail":
      return {
        ...state,
        rows: [...rows, { kind: "guardrail", key: `guardrail-${rows.length}`, name: event.name, outcome: event.outcome, detail: event.detail, at: event.at }],
      };
    case "final":
      return { ...state, report: event.report, status: "done" };
  }
}

const FROZEN: readonly TraceStatus[] = ["done", "failed", "cancelled"];

export function traceReducer(state: TraceState, action: TraceAction): TraceState {
  switch (action.type) {
    case "begin":
      return { ...initialTraceState(action.plannerRequested), status: "running" };
    case "stream_closed":
      // A stream that ends without a final event is a truncated run, never a silent success.
      return state.status === "running"
        ? { ...state, status: "failed", error: "The investigation ended before a report arrived." }
        : state;
    case "failed":
      return FROZEN.includes(state.status) ? state : { ...state, status: "failed", error: action.message };
    case "cancelled":
      return state.status === "running" ? { ...state, status: "cancelled" } : state;
    default:
      if (FROZEN.includes(state.status)) return state;
      return applyEvent({ ...state, status: "running" }, action);
  }
}

/** True when the planner that ran is not the one the person asked for. */
export function plannerFellBack(state: TraceState): boolean {
  return state.plannerUsed !== null && state.plannerUsed !== state.plannerRequested;
}

export function countToolCalls(rows: readonly TraceRow[]): number {
  return rows.filter((row) => row.kind === "tool").length;
}
