import { describe, expect, it } from "vitest";
import type { InvestigationReport, Planner, TraceEvent } from "@/lib/contracts";
import { countToolCalls, initialTraceState, plannerFellBack, traceReducer, type TraceAction, type TraceState } from "./traceState";

const REPORT: InvestigationReport = {
  caseId: "CLM-000001",
  planner: "playbook",
  model: null,
  recommendation: "pay",
  confidence: "high",
  summary: "No signal beyond the baseline.",
  findings: [],
  lawCitations: [],
  nextSteps: [],
  limits: ["Simulated claim."],
  requiresHumanApproval: true,
  steps: 3,
  toolCalls: 2,
  evidence: [],
};

const start = (planner: Planner): TraceEvent => ({ type: "start", caseId: "CLM-000001", planner, at: 0 });
const plan = (step: number): TraceEvent => ({ type: "plan", step, rationale: `Plan ${step}`, at: step * 10 });
const call = (callId: string): TraceEvent => ({
  type: "tool_call",
  step: 1,
  callId,
  tool: "get_case",
  input: { caseId: "CLM-000001" },
  at: 20,
});
const result = (callId: string, evidenceId: string | null = "E1"): TraceEvent => ({
  type: "tool_result",
  callId,
  ok: true,
  evidenceId,
  summary: "Loaded",
  ms: 12,
  at: 40,
});
const guardrail = (outcome: "pass" | "warn" | "block"): TraceEvent => ({
  type: "guardrail",
  name: "injection_pattern",
  outcome,
  detail: `outcome ${outcome}`,
  at: 50,
});

function run(actions: readonly TraceAction[], planner: Planner = "playbook"): TraceState {
  return actions.reduce(traceReducer, initialTraceState(planner));
}

describe("traceReducer rows", () => {
  it("pairs a tool result with its call by callId into one row", () => {
    const state = run([start("playbook"), call("c1"), guardrail("pass"), result("c1")]);
    expect(state.rows.map((row) => row.kind)).toEqual(["tool", "guardrail"]);
    const row = state.rows[0];
    expect(row.kind === "tool" && row.call?.tool).toBe("get_case");
    expect(row.kind === "tool" && row.result?.evidenceId).toBe("E1");
  });

  it("keeps a call with no result yet as a pending row", () => {
    const state = run([start("playbook"), call("c1")]);
    const row = state.rows[0];
    expect(row.kind === "tool" && row.result).toBeNull();
    expect(countToolCalls(state.rows)).toBe(1);
  });

  it("renders an orphan result as its own row", () => {
    const state = run([start("playbook"), result("ghost", null)]);
    expect(state.rows).toHaveLength(1);
    const row = state.rows[0];
    expect(row.kind === "tool" && row.call).toBeNull();
    expect(row.kind === "tool" && row.result?.summary).toBe("Loaded");
  });

  it("fills in the call when it arrives after its result", () => {
    const state = run([start("playbook"), result("c9"), call("c9")]);
    expect(state.rows).toHaveLength(1);
    const row = state.rows[0];
    expect(row.kind === "tool" && row.call?.step).toBe(1);
    expect(row.kind === "tool" && row.result?.ok).toBe(true);
  });

  it("keeps plan, tool and guardrail rows in arrival order", () => {
    const state = run([start("playbook"), plan(1), guardrail("pass"), call("c1"), guardrail("warn"), result("c1"), guardrail("block"), plan(2)]);
    expect(state.rows.map((row) => row.kind)).toEqual(["plan", "guardrail", "tool", "guardrail", "guardrail", "plan"]);
    const outcomes = state.rows.flatMap((row) => (row.kind === "guardrail" ? [row.outcome] : []));
    expect(outcomes).toEqual(["pass", "warn", "block"]);
  });

  it("gives every row a unique key", () => {
    const state = run([start("playbook"), plan(1), guardrail("pass"), call("c1"), result("c1"), guardrail("pass"), plan(2)]);
    const keys = state.rows.map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("traceReducer lifecycle", () => {
  it("sets done and stores the report on the final event, then ignores later events", () => {
    const done = run([start("playbook"), plan(1), { type: "final", report: REPORT, at: 90 }]);
    expect(done.status).toBe("done");
    expect(done.report).toEqual(REPORT);
    expect(traceReducer(done, plan(2))).toBe(done);
  });

  it("moves to running on the first event", () => {
    expect(run([start("playbook")]).status).toBe("running");
  });

  it("clears the previous run when a new one begins", () => {
    const previous = run([start("playbook"), plan(1), { type: "final", report: REPORT, at: 90 }]);
    const next = traceReducer(previous, { type: "begin", plannerRequested: "llm" });
    expect(next).toMatchObject({ status: "running", plannerRequested: "llm", plannerUsed: null, rows: [], report: null, error: null });
  });

  it("turns a stream that ends without a report into a failure", () => {
    const state = run([start("playbook"), plan(1), { type: "stream_closed" }]);
    expect(state.status).toBe("failed");
    expect(state.error).toMatch(/before a report/);
    expect(state.rows).toHaveLength(1);
  });

  it("leaves a finished run alone when the stream closes", () => {
    const done = run([start("playbook"), { type: "final", report: REPORT, at: 90 }]);
    expect(traceReducer(done, { type: "stream_closed" })).toBe(done);
  });

  it("records a failure message and keeps the rows so far", () => {
    const state = run([start("playbook"), plan(1), { type: "failed", message: "The connection failed." }]);
    expect(state).toMatchObject({ status: "failed", error: "The connection failed." });
    expect(state.rows).toHaveLength(1);
  });

  it("freezes a cancelled run against late events and late failures", () => {
    const cancelled = run([start("playbook"), plan(1), { type: "cancelled" }]);
    expect(cancelled.status).toBe("cancelled");
    expect(traceReducer(cancelled, plan(2))).toBe(cancelled);
    expect(traceReducer(cancelled, { type: "failed", message: "late" })).toBe(cancelled);
  });

  it("ignores a cancel when nothing is running", () => {
    const idle = initialTraceState("playbook");
    expect(traceReducer(idle, { type: "cancelled" })).toBe(idle);
  });
});

describe("plannerFellBack", () => {
  it("is true when the planner used differs from the one requested", () => {
    expect(plannerFellBack(run([start("playbook")], "llm"))).toBe(true);
  });

  it("is false when they match", () => {
    expect(plannerFellBack(run([start("llm")], "llm"))).toBe(false);
  });

  it("is false before the start event says which planner ran", () => {
    expect(plannerFellBack(initialTraceState("llm"))).toBe(false);
  });
});
