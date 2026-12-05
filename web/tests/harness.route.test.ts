import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TraceEvent } from "../lib/contracts";
import { createRateLimiter } from "../lib/http/guard";
import { createDailyCap } from "../lib/harness/llm-budget";
import { handleInvestigate, MAX_BODY_BYTES, type InvestigateHandlerOptions } from "../lib/harness/stream";
import type { HarnessRuntime } from "../lib/harness/runtime";
import { findCase, loadFixtures } from "./fixtures/harness-support";

/** Lets the route-module tests switch the mocked runtime between "no model" and "model ready". */
const mockedModel = vi.hoisted(() => ({ ready: false }));

vi.mock("../lib/harness/runtime", async () => {
  const { loadFixtures: load } = await import("./fixtures/harness-support");
  const f = load();
  const planner = { modelId: "stub-model", run: async (): Promise<never> => { throw new Error("stub model failure"); } };
  return {
    getRuntime: async (): Promise<HarnessRuntime> => ({
      deps: f.deps,
      data: f.data,
      llm: mockedModel.ready ? { kind: "ready", planner } : { kind: "unavailable", reason: "no model key in tests" },
    }),
  };
});

const fixtures = loadFixtures();
const runtime: HarnessRuntime = { deps: fixtures.deps, data: fixtures.data, llm: { kind: "unavailable", reason: "no model key in tests" } };
const caseId = findCase((c) => c.truth.isFraud && c.ringId !== null, "a ring fraud").id;

function post(body: unknown, headers: Record<string, string> = {}, raw?: string): Request {
  return new Request("http://localhost/api/investigate", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: raw ?? JSON.stringify(body),
  });
}

const options = (limit = 100, llmLimit = 100, llmCap = 100): InvestigateHandlerOptions => ({
  limiter: createRateLimiter({ limit, windowMs: 60_000 }),
  llmLimiter: createRateLimiter({ limit: llmLimit, windowMs: 60_000 }),
  llmBudget: createDailyCap(llmCap),
  runtime: async () => runtime,
});

/** A runtime whose model is "ready". The planner counts its runs and fails, so the run falls back. */
function readyRuntime(): { runtime: HarnessRuntime; runs: () => number } {
  let runs = 0;
  const planner = { modelId: "stub-model", run: async (): Promise<never> => { runs += 1; throw new Error("stub model failure"); } };
  return { runtime: { ...runtime, llm: { kind: "ready", planner } }, runs: () => runs };
}

const withRuntime = (rt: HarnessRuntime, base: InvestigateHandlerOptions): InvestigateHandlerOptions => ({ ...base, runtime: async () => rt });

async function readEvents(response: Response): Promise<{ events: TraceEvent[]; chunks: number }> {
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("the response has no body");
  const decoder = new TextDecoder();
  let text = "";
  let chunks = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks += 1;
    text += decoder.decode(value, { stream: true });
  }
  const lines = text.split("\n").filter((line) => line !== "");
  return { events: lines.map((line) => TraceEvent.parse(JSON.parse(line))), chunks };
}

describe("POST /api/investigate", () => {
  it("streams newline-delimited TraceEvents from a start event to a final report", async () => {
    const response = await handleInvestigate(post({ caseId }), options());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { events, chunks } = await readEvents(response);
    expect(events[0]).toMatchObject({ type: "start", caseId, planner: "playbook" });
    const last = events.at(-1);
    expect(last?.type).toBe("final");
    expect(chunks).toBeGreaterThan(5);
    expect(events.filter((e) => e.type === "tool_call").length).toBeGreaterThan(3);
    if (last?.type === "final") {
      expect(last.report.caseId).toBe(caseId);
      expect(last.report.requiresHumanApproval).toBe(true);
    }
  });

  it("emits every tool_call before its tool_result, and every event with a time", async () => {
    const { events } = await readEvents(await handleInvestigate(post({ caseId }), options()));
    const opened = new Set<string>();
    for (const e of events) {
      if (e.type === "tool_call") opened.add(e.callId);
      if (e.type === "tool_result") expect(opened.has(e.callId)).toBe(true);
      expect(Number.isFinite(e.at)).toBe(true);
    }
  });

  it("explains in the trace that the model is unavailable when the llm planner is asked for, then runs the playbook", async () => {
    const { events } = await readEvents(await handleInvestigate(post({ caseId, planner: "llm" }), options()));
    expect(events[0]).toMatchObject({ type: "start", planner: "llm" });
    const plan = events.find((e) => e.type === "plan");
    expect(plan?.type === "plan" && plan.rationale).toContain("unavailable (no model key in tests)");
    const last = events.at(-1);
    expect(last?.type === "final" && last.report.planner).toBe("playbook");
  });

  it("answers 404 for a case that does not exist", async () => {
    const response = await handleInvestigate(post({ caseId: "CLM-999999" }), options());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "unknown case" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects a malformed body with 422 and names the field", async () => {
    for (const body of [{ caseId: "nope" }, { caseId, planner: "oracle" }, {}]) {
      const response = await handleInvestigate(post(body), options());
      expect(response.status).toBe(422);
    }
    const named = await handleInvestigate(post({ caseId: "nope" }), options());
    expect((await named.json()) as { error: string }).toEqual({ error: "invalid fields: caseId" });
  });

  it("rejects a wrong content type, invalid JSON and a body over 1 KB", async () => {
    expect((await handleInvestigate(post({ caseId }, { "content-type": "text/plain" }), options())).status).toBe(415);
    expect((await handleInvestigate(post(null, {}, "{not json"), options())).status).toBe(400);
    const big = JSON.stringify({ caseId, pad: "x".repeat(MAX_BODY_BYTES) });
    expect((await handleInvestigate(post(null, {}, big), options())).status).toBe(413);
    const understated = post(null, { "content-length": "10" }, big);
    expect((await handleInvestigate(understated, options())).status).toBe(413);
  });

  it("rate limits per client with a retry-after header", async () => {
    const limited = options(2);
    const asClient = (ip: string): Request => post({ caseId }, { "x-forwarded-for": ip });
    expect((await handleInvestigate(asClient("203.0.113.1"), limited)).status).toBe(200);
    expect((await handleInvestigate(asClient("203.0.113.1"), limited)).status).toBe(200);
    const blocked = await handleInvestigate(asClient("203.0.113.1"), limited);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await handleInvestigate(asClient("203.0.113.2"), limited)).status).toBe(200);
  });

  it("answers 503 without leaking paths when the runtime cannot be built", async () => {
    const broken: InvestigateHandlerOptions = {
      ...options(5),
      runtime: async (): Promise<HarnessRuntime> => { throw new Error("Missing data artifact cases.json at C:\\secret\\place"); },
    };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await handleInvestigate(post({ caseId }), broken);
    quiet.mockRestore();
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });

  it("stops quietly when the client disconnects mid-stream", async () => {
    const response = await handleInvestigate(post({ caseId }), options());
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(response.status).toBe(200);
  });
});

describe("the model spend gates", () => {
  // The stub model throws on purpose; the run logs that failure server-side.
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });
  const asClient = (ip: string, planner: "llm" | "playbook"): Request => post({ caseId, planner }, { "x-forwarded-for": ip });

  it("limits llm requests per client more tightly than playbook requests, with retry-after", async () => {
    const { runtime: ready, runs } = readyRuntime();
    const limited = withRuntime(ready, options(100, 2));
    for (let i = 0; i < 2; i++) await readEvents(await handleInvestigate(asClient("203.0.113.9", "llm"), limited));
    const blocked = await handleInvestigate(asClient("203.0.113.9", "llm"), limited);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(runs()).toBe(2);
    // The same client can still run the free playbook, and another client can still use the model.
    expect((await handleInvestigate(asClient("203.0.113.9", "playbook"), limited)).status).toBe(200);
    expect((await handleInvestigate(asClient("203.0.113.10", "llm"), limited)).status).toBe(200);
  });

  it("does not spend the llm limit or the daily cap on a playbook request, or when no model is ready", async () => {
    const { runtime: ready, runs } = readyRuntime();
    const limited = withRuntime(ready, options(100, 1, 1));
    for (let i = 0; i < 3; i++) await readEvents(await handleInvestigate(asClient("203.0.113.20", "playbook"), limited));
    expect(runs()).toBe(0);
    const unready = options(100, 1, 1);
    for (let i = 0; i < 3; i++) expect((await handleInvestigate(asClient("203.0.113.21", "llm"), unready)).status).toBe(200);
    expect((await handleInvestigate(asClient("203.0.113.22", "llm"), withRuntime(ready, limited))).status).toBe(200);
    expect(runs()).toBe(1);
  });

  it("falls back silently to the playbook once the daily cap is spent, and says why in the trace", async () => {
    const { runtime: ready, runs } = readyRuntime();
    const capped = withRuntime(ready, options(100, 100, 1));
    await readEvents(await handleInvestigate(asClient("203.0.113.30", "llm"), capped));
    expect(runs()).toBe(1);
    const response = await handleInvestigate(asClient("203.0.113.31", "llm"), capped);
    expect(response.status).toBe(200);
    const { events } = await readEvents(response);
    expect(runs()).toBe(1);
    const plan = events.find((e) => e.type === "plan");
    expect(plan?.type === "plan" && plan.rationale).toContain("unavailable (this server's daily limit on model investigations is reached)");
    const last = events.at(-1);
    expect(last?.type === "final" && last.report.planner).toBe("playbook");
  });

  it("a cap of zero turns the model off for every request", async () => {
    const { runtime: ready, runs } = readyRuntime();
    const off = withRuntime(ready, options(100, 100, 0));
    const { events } = await readEvents(await handleInvestigate(asClient("203.0.113.40", "llm"), off));
    expect(runs()).toBe(0);
    expect(events.at(-1)?.type).toBe("final");
  });

  it("stops before the first tool call when the request is already cancelled, and still ends with a final report", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelled = new Request("http://localhost/api/investigate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caseId }),
      signal: controller.signal,
    });
    const { events } = await readEvents(await handleInvestigate(cancelled, options()));
    expect(events.filter((e) => e.type === "tool_call")).toEqual([]);
    const last = events.at(-1);
    expect(last?.type).toBe("final");
    expect(last?.type === "final" && last.report.requiresHumanApproval).toBe(true);
  });
});

describe("the route module", () => {
  it("wires the handler to the runtime, with a limit of 20 requests a minute per client", async () => {
    const { POST } = await import("../app/api/investigate/route");
    const ip = { "x-forwarded-for": "198.51.100.77" };
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const response = await POST(post({ caseId }, ip));
      statuses.push(response.status);
      if (response.status === 200) await readEvents(response);
    }
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it("limits llm requests to 5 a minute per client", async () => {
    const { POST } = await import("../app/api/investigate/route");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockedModel.ready = true;
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const response = await POST(post({ caseId, planner: "llm" }, { "x-forwarded-for": "198.51.100.88" }));
        statuses.push(response.status);
        if (response.status === 200) await readEvents(response);
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    } finally {
      mockedModel.ready = false;
      quiet.mockRestore();
    }
  });

  it("exports only HTTP methods and route config", async () => {
    const route = await import("../app/api/investigate/route");
    expect(Object.keys(route).sort()).toEqual(["POST", "maxDuration"]);
  });
});
