import { describe, expect, it } from "vitest";
import type { ToolName, TraceEvent } from "../lib/contracts";
import { Investigation, type InvestigationInit } from "../lib/harness/executor";
import { caseById, findCase, loadFixtures } from "./fixtures/harness-support";

const fixtures = loadFixtures();
const target = findCase((c) => c.ringId === null && !c.truth.isFraud, "plain honest claim");

function setup(extra: Partial<InvestigationInit> = {}): { inv: Investigation; events: TraceEvent[] } {
  const events: TraceEvent[] = [];
  const inv = new Investigation({ caseFile: target, deps: fixtures.deps, data: fixtures.data, emit: (e) => events.push(e), ...extra });
  return { inv, events };
}

const guardrails = (events: readonly TraceEvent[]) => events.flatMap((e) => (e.type === "guardrail" ? [e] : []));

describe("evidence and trace", () => {
  it("numbers evidence E1, E2 in call order and traces call then result", async () => {
    const { inv, events } = setup();
    const first = await inv.call("get_case", { caseId: target.id });
    const second = await inv.call("score_claim", {});
    expect(first).toMatchObject({ ok: true, evidenceId: "E1" });
    expect(second).toMatchObject({ ok: true, evidenceId: "E2" });
    expect(inv.evidence.map((e) => [e.id, e.tool])).toEqual([["E1", "get_case"], ["E2", "score_claim"]]);
    const kinds = events.map((e) => e.type);
    expect(kinds).toEqual(["tool_call", "tool_result", "tool_call", "tool_result"]);
    const result = events[1];
    expect(result.type === "tool_result" && result.evidenceId).toBe("E1");
  });

  it("gives each call an id that the call and result events share", async () => {
    const { inv, events } = setup();
    await inv.call("run_scenarios", {});
    const [call, result] = events;
    expect(call.type === "tool_call" && result.type === "tool_result" && call.callId === result.callId).toBe(true);
  });

  it("stamps events with non-decreasing elapsed time", async () => {
    let tick = 0;
    const { inv, events } = setup({ now: () => (tick += 5) });
    await inv.call("score_claim", {});
    await inv.call("run_scenarios", {});
    const times = events.map((e) => e.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("validation and unknown tools", () => {
  it("refuses a tool that does not exist, with a guardrail event", async () => {
    const { inv, events } = setup();
    const result = await inv.call("approve_payment", { amount: 1 });
    expect(result).toMatchObject({ ok: false, reason: "unknown_tool" });
    expect(guardrails(events)[0]).toMatchObject({ name: "action_policy", outcome: "block" });
    expect(inv.evidence).toHaveLength(0);
    expect(inv.toolCalls).toBe(0);
  });

  it("rejects invalid input, records no evidence and does not retry", async () => {
    const { inv, events } = setup();
    const result = await inv.call("get_case", { caseId: 42 });
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(inv.evidence).toHaveLength(0);
    expect(events.filter((e) => e.type === "tool_result")).toHaveLength(1);
  });

  it("strips keys the schema does not name instead of passing them to the tool", async () => {
    const { inv } = setup();
    expect(await inv.call("score_claim", { overrides: undefined, injected: "x" })).toMatchObject({ ok: true });
  });

  it("refuses a disabled tool", async () => {
    const { inv } = setup({ disabledTools: new Set<ToolName>(["ring_report"]) });
    expect(inv.isEnabled("ring_report")).toBe(false);
    expect(await inv.call("ring_report", {})).toMatchObject({ ok: false, reason: "disabled" });
  });
});

describe("retry", () => {
  it("retries a transient failure once and succeeds", async () => {
    let calls = 0;
    const deps = {
      ...fixtures.deps,
      scoreFeatures: (features: Readonly<Record<string, number>>) => {
        calls += 1;
        if (calls === 1) throw new Error("transient");
        return fixtures.deps.scoreFeatures(features);
      },
    };
    const { inv } = setup({ deps });
    expect(await inv.call("score_claim", {})).toMatchObject({ ok: true, evidenceId: "E1" });
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it("gives up after one retry and reports a failure", async () => {
    let calls = 0;
    const deps = {
      ...fixtures.deps,
      scoreFeatures: () => {
        calls += 1;
        throw new Error("model is down");
      },
    };
    const { inv, events } = setup({ deps });
    const result = await inv.call("score_claim", {});
    expect(result).toMatchObject({ ok: false, reason: "failed" });
    expect(calls).toBe(2); // the first attempt and exactly one retry
    expect(inv.evidence).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ type: "tool_result", ok: false });
  });

  it("does not retry a failure that retrying cannot fix", async () => {
    let calls = 0;
    const deps = { ...fixtures.deps, scoreFeatures: (f: Readonly<Record<string, number>>) => ((calls += 1), fixtures.deps.scoreFeatures(f)) };
    const { inv } = setup({ deps });
    const result = await inv.call("score_claim", { overrides: { nope: 1 } });
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(calls).toBe(0);
  });
});

describe("loop detection", () => {
  it("blocks an identical repeated call and points at the earlier evidence", async () => {
    const { inv, events } = setup();
    await inv.call("run_scenarios", {});
    const again = await inv.call("run_scenarios", {});
    expect(again).toMatchObject({ ok: false, reason: "loop", evidenceId: "E1" });
    expect(guardrails(events).find((g) => g.name === "loop_detection")).toMatchObject({ outcome: "block" });
    expect(inv.evidence).toHaveLength(1);
  });

  it("treats key order as irrelevant when comparing calls", async () => {
    const { inv } = setup();
    const feature = Object.keys(target.features).slice(0, 2);
    await inv.call("score_claim", { overrides: { [feature[0]]: 1, [feature[1]]: 2 } });
    const again = await inv.call("score_claim", { overrides: { [feature[1]]: 2, [feature[0]]: 1 } });
    expect(again).toMatchObject({ ok: false, reason: "loop" });
  });

  it("allows the same tool with different input", async () => {
    const { inv } = setup();
    const feature = Object.keys(target.features)[0];
    await inv.call("score_claim", { overrides: { [feature]: 1 } });
    expect(await inv.call("score_claim", { overrides: { [feature]: 2 } })).toMatchObject({ ok: true });
  });

  it("ensure reuses the earlier evidence instead of blocking", async () => {
    const { inv, events } = setup();
    const first = await inv.call("run_scenarios", {});
    const reused = await inv.ensure("run_scenarios", {});
    expect(reused).toMatchObject({ ok: true, evidenceId: first.ok ? first.evidenceId : "" });
    expect(guardrails(events)).toHaveLength(0);
    expect(inv.evidence).toHaveLength(1);
  });
});

describe("budgets", () => {
  it("refuses tool calls past the tool-call budget", async () => {
    const { inv, events } = setup({ limits: { maxToolCalls: 2 } });
    await inv.call("get_case", { caseId: target.id });
    await inv.call("run_scenarios", {});
    const over = await inv.call("score_claim", {});
    expect(over).toMatchObject({ ok: false, reason: "budget" });
    expect(guardrails(events).at(-1)).toMatchObject({ name: "budget", outcome: "block" });
  });

  it("refuses steps past the step budget", () => {
    const { inv, events } = setup({ limits: { maxSteps: 2 } });
    expect([inv.step("a"), inv.step("b"), inv.step("c")]).toEqual([true, true, false]);
    expect(guardrails(events)).toHaveLength(1);
    expect(events.filter((e) => e.type === "plan")).toHaveLength(2);
  });

  it("starts a fresh budget for a new phase and keeps the ledger", async () => {
    const { inv } = setup({ limits: { maxSteps: 1, maxToolCalls: 1 } });
    inv.step();
    await inv.call("run_scenarios", {});
    expect(await inv.call("score_claim", {})).toMatchObject({ reason: "budget" });
    inv.beginPhase();
    expect(inv.step()).toBe(true);
    expect(await inv.call("score_claim", {})).toMatchObject({ ok: true, evidenceId: "E2" });
    expect(inv.steps).toBe(2);
  });

  it("scopes get_case to the case under investigation", async () => {
    const { inv } = setup();
    const other = caseById(fixtures.cases.find((c) => c.id !== target.id)?.id ?? target.id);
    expect(await inv.call("get_case", { caseId: other.id })).toMatchObject({ ok: false });
  });
});
