import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import type { TraceEvent } from "../lib/contracts";
import { DEFAULT_LIMITS } from "../lib/harness/constants";
import { Investigation } from "../lib/harness/executor";
import { MAX_OUTPUT_TOKENS, plannerFor } from "../lib/harness/llm";
import { createDailyCap, dailyCapFromEnv, DEFAULT_DAILY_CALL_CAP } from "../lib/harness/llm-budget";
import { investigate, type LlmChoice } from "../lib/harness/run";
import { verifyReport } from "../lib/harness/verify";
import { answerFrom, answerStep, callsFrom, scriptedModel, toolStep } from "./fixtures/mock-llm";
import { findCase, loadFixtures, runTraced } from "./fixtures/harness-support";

const fixtures = loadFixtures();
const ready = (model: MockLanguageModelV4): LlmChoice => ({ kind: "ready", planner: plannerFor(model, model.modelId) });
const DAY = 86_400_000;

function newInvestigation(limits: ConstructorParameters<typeof Investigation>[0]["limits"], signal?: AbortSignal) {
  const events: TraceEvent[] = [];
  const caseFile = fixtures.cases[0];
  const inv = new Investigation({
    caseFile, deps: fixtures.deps, data: fixtures.data, emit: (e) => events.push(e), limits,
    ...(signal === undefined ? {} : { signal }),
  });
  return { inv, events, caseFile };
}

describe("the daily cap on model investigations", () => {
  it("allows exactly the cap, then refuses", () => {
    const cap = createDailyCap(3);
    expect([cap.take(), cap.take(), cap.take(), cap.take(), cap.take()]).toEqual([true, true, true, false, false]);
  });

  it("starts a fresh count on the next UTC day, and not before", () => {
    const cap = createDailyCap(1);
    const noon = 20_000 * DAY + DAY / 2;
    expect(cap.take(noon)).toBe(true);
    expect(cap.take(noon + 1000)).toBe(false);
    expect(cap.take(21_000 * DAY)).toBe(true);
    expect(cap.take(21_000 * DAY + 1)).toBe(false);
  });

  it("a cap of zero never allows a call", () => {
    expect(createDailyCap(0).take()).toBe(false);
  });

  it("reads LLM_DAILY_CALL_CAP as a whole number and falls back to 200 for anything else", () => {
    expect(DEFAULT_DAILY_CALL_CAP).toBe(200);
    expect(dailyCapFromEnv({})).toBe(200);
    expect(dailyCapFromEnv({ LLM_DAILY_CALL_CAP: "50" })).toBe(50);
    expect(dailyCapFromEnv({ LLM_DAILY_CALL_CAP: " 7 " })).toBe(7);
    expect(dailyCapFromEnv({ LLM_DAILY_CALL_CAP: "0" })).toBe(0);
    for (const bad of ["abc", "-5", "1e3", "2.5", "", "1000000"]) expect(dailyCapFromEnv({ LLM_DAILY_CALL_CAP: bad }), bad).toBe(200);
  });
});

describe("one investigation's model spend", () => {
  it("asks the model for at most MAX_OUTPUT_TOKENS per request", async () => {
    const c = findCase((x) => x.truth.isFraud, "a fraud");
    const playbook = await runTraced(c);
    const model = scriptedModel([toolStep(callsFrom(playbook.events)), answerStep(answerFrom(playbook.report))]);
    await runTraced(c, { planner: "llm", llm: ready(model) });
    expect(MAX_OUTPUT_TOKENS).toBeLessThanOrEqual(1000);
    expect(model.doGenerateCalls.length).toBeGreaterThan(0);
    for (const call of model.doGenerateCalls) expect(call.maxOutputTokens).toBe(MAX_OUTPUT_TOKENS);
  });

  it("chains the caller's cancellation into the model request", async () => {
    const c = findCase((x) => x.truth.isFraud, "a fraud");
    const playbook = await runTraced(c);
    const model = scriptedModel([toolStep(callsFrom(playbook.events)), answerStep(answerFrom(playbook.report))]);
    const controller = new AbortController();
    await investigate({ caseFile: c, deps: fixtures.deps, data: fixtures.data, planner: "llm", llm: ready(model), emit: () => undefined, signal: controller.signal });
    const sent = model.doGenerateCalls[0].abortSignal;
    expect(sent).toBeDefined();
    expect(sent?.aborted).toBe(false);
    controller.abort();
    expect(sent?.aborted).toBe(true);
  });

  it("starts no further tool call once the request is cancelled, and still ends with a safe final report", async () => {
    const c = findCase((x) => x.truth.isFraud && x.ringId !== null, "a ring fraud");
    const playbook = await runTraced(c);
    const calls = callsFrom(playbook.events);
    const model = scriptedModel([toolStep(calls.slice(0, 1)), toolStep(calls.slice(1)), answerStep(answerFrom(playbook.report))]);
    const controller = new AbortController();
    const events: TraceEvent[] = [];
    const emit = (e: TraceEvent): void => {
      events.push(e);
      if (e.type === "tool_result") controller.abort();
    };
    const report = await investigate({ caseFile: c, deps: fixtures.deps, data: fixtures.data, planner: "llm", llm: ready(model), emit, signal: controller.signal });
    expect(events.filter((e) => e.type === "tool_call")).toHaveLength(1);
    expect(events.at(-1)?.type).toBe("final");
    expect(report.requiresHumanApproval).toBe(true);
    expect(verifyReport(report, fixtures.data).ok).toBe(true);
  });

  it("refuses steps and calls on a cancelled run without noise in the trace", async () => {
    const controller = new AbortController();
    const { inv, events, caseFile } = newInvestigation(undefined, controller.signal);
    controller.abort();
    expect(inv.aborted).toBe(true);
    expect(inv.step("planning")).toBe(false);
    const result = await inv.call("get_case", { caseId: caseFile.id });
    expect(result).toMatchObject({ ok: false, reason: "aborted" });
    expect(events).toEqual([]);
    expect(inv.evidence).toHaveLength(0);
  });
});

describe("the ceiling across planner phases", () => {
  const limits = { maxSteps: 3, maxToolCalls: 3, maxTotalSteps: 4, maxTotalToolCalls: 5 };

  it("a new phase gets fresh per-phase budgets but not a fresh total", async () => {
    const { inv, events, caseFile } = newInvestigation(limits);
    const id = caseFile.id;
    for (let i = 0; i < 3; i++) expect(inv.step()).toBe(true);
    expect(inv.step()).toBe(false);
    const first = [{ n: "get_case", i: { caseId: id } }, { n: "score_claim", i: {} }, { n: "run_scenarios", i: {} }];
    for (const { n, i } of first) expect((await inv.call(n, i)).ok, n).toBe(true);
    expect(await inv.call("screen_payee", {})).toMatchObject({ ok: false, reason: "budget" });

    inv.beginPhase();
    expect(inv.step()).toBe(true);
    expect(inv.step()).toBe(false);
    expect((await inv.call("screen_payee", {})).ok).toBe(true);
    expect((await inv.call("ring_report", {})).ok).toBe(true);
    expect(await inv.call("search_law", { query: "fraud act" })).toMatchObject({ ok: false, reason: "budget" });

    expect([inv.steps, inv.toolCalls]).toEqual([4, 5]);
    const details = events.flatMap((e) => (e.type === "guardrail" && e.name === "budget" ? [e.detail] : []));
    expect(details).toEqual([
      "step budget of 3 is spent",
      "tool-call budget of 3 is spent",
      "total step ceiling of 4 is spent",
      "total tool-call ceiling of 5 is spent",
    ]);
  });

  it("a model that burns its whole budget leaves the fallback playbook only what the ceiling allows", async () => {
    const c = findCase((x) => x.truth.isFraud && x.ringId !== null, "a ring fraud");
    const burn = Array.from({ length: DEFAULT_LIMITS.maxToolCalls }, (_, i) => ({ name: "search_law", input: { query: `statute number ${i}` } }));
    const model = scriptedModel([toolStep(burn), answerStep({ recommendation: "pay", note: "" })]);
    const { report, events } = await runTraced(c, { planner: "llm", llm: ready(model) });
    expect(report.toolCalls).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTotalToolCalls);
    expect(report.steps).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTotalSteps);
    expect(report.planner).toBe("playbook");
    expect(report.requiresHumanApproval).toBe(true);
    expect(verifyReport(report, fixtures.data).ok).toBe(true);
    const spent = events.flatMap((e) => (e.type === "guardrail" && e.name === "budget" ? [e.detail] : []));
    expect(spent.some((d) => d.includes("total tool-call ceiling"))).toBe(true);
  });

  it("a model that loops forever still cannot pass the step or tool-call ceilings", async () => {
    const c = findCase((x) => x.truth.isFraud, "a fraud");
    let n = 0;
    const looping = new MockLanguageModelV4({
      modelId: "mock-investigator",
      doGenerate: async () => toolStep([{ name: "search_law", input: { query: `statute number ${n++}` } }]),
    });
    const { report } = await runTraced(c, { planner: "llm", llm: ready(looping) });
    expect(report.toolCalls).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTotalToolCalls);
    expect(report.steps).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTotalSteps);
    expect(report.requiresHumanApproval).toBe(true);
  });
});
