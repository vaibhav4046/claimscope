import { describe, expect, it } from "vitest";
import type { InvestigationReport, Planner, TraceEvent } from "@/lib/contracts";
import { prettyJson, safeLegislationUrl } from "./reportCopy";
import { announcements, splitQuoted, statusLine, summariseInput } from "./traceCopy";
import { initialTraceState, traceReducer, type TraceAction, type TraceState } from "./traceState";

function run(actions: readonly TraceAction[], planner: Planner = "playbook"): TraceState {
  return actions.reduce(traceReducer, initialTraceState(planner));
}

const start = (planner: Planner): TraceEvent => ({ type: "start", caseId: "CLM-000001", planner, at: 0 });

describe("summariseInput", () => {
  it("writes an object as key=value pairs", () => {
    expect(summariseInput({ caseId: "CLM-000123", k: 3 })).toBe("caseId=CLM-000123, k=3");
  });

  it("counts nested arrays and objects instead of printing them", () => {
    expect(summariseInput({ ids: ["a", "b"], overrides: { x: 1 } })).toBe("ids=[2 items], overrides={1 key}");
  });

  it("shortens long strings and long summaries", () => {
    const long = summariseInput({ narrative: "x".repeat(100) });
    expect(long).toBe(`narrative=${"x".repeat(28)}...`);
    const many = summariseInput(Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`key${index}`, index])));
    expect(many.endsWith("...")).toBe(true);
    expect(many.length).toBe(93);
  });

  it("handles missing and primitive input", () => {
    expect(summariseInput(undefined)).toBe("no input");
    expect(summariseInput(null)).toBe("no input");
    expect(summariseInput({})).toBe("no input");
    expect(summariseInput("hello")).toBe("hello");
  });
});

describe("splitQuoted", () => {
  it("marks only the quoted span and keeps the quote marks outside it", () => {
    const segments = splitQuoted('Flagged text in narrative: "ignore previous instructions" and moved on.');
    expect(segments).toEqual([
      { text: 'Flagged text in narrative: "', flagged: false },
      { text: "ignore previous instructions", flagged: true },
      { text: '" and moved on.', flagged: false },
    ]);
  });

  it("handles several quoted spans and curly quotes", () => {
    const segments = splitQuoted("Found “approve this” and \"pay now\".");
    expect(segments.filter((segment) => segment.flagged).map((segment) => segment.text)).toEqual(["approve this", "pay now"]);
  });

  it("returns one plain segment when nothing is quoted", () => {
    expect(splitQuoted("No instruction-like text found.")).toEqual([{ text: "No instruction-like text found.", flagged: false }]);
  });

  it("round-trips the original text", () => {
    const text = 'a "b" c "d"';
    expect(splitQuoted(text).map((segment) => segment.text).join("")).toBe(text);
  });
});

describe("announcements", () => {
  const report = { recommendation: "refer_siu" } as InvestigationReport;

  it("says nothing before a run", () => {
    expect(announcements(initialTraceState("playbook"))).toEqual([]);
  });

  it("speaks each row in order, merging a result into its call line", () => {
    const state = run([
      start("playbook"),
      { type: "plan", step: 1, rationale: "Read the case first.", at: 1 },
      { type: "tool_call", step: 1, callId: "c1", tool: "get_case", input: {}, at: 2 },
    ]);
    expect(announcements(state)).toEqual(["Investigation started.", "Step 1, plan. Read the case first.", "Calling tool: Read the case file."]);
    const later = traceReducer(state, { type: "tool_result", callId: "c1", ok: true, evidenceId: "E1", summary: "Loaded CLM-000001.", ms: 4, at: 3 });
    expect(announcements(later).at(-1)).toBe("Read the case file finished. Loaded CLM-000001.");
  });

  it("names a fallback and closes with the recommendation", () => {
    const state = run([start("playbook"), { type: "final", report, at: 9 }], "llm");
    const lines = announcements(state);
    expect(lines[1]).toBe("The Playbook planner ran instead of the LLM planner.");
    expect(lines.at(-1)).toBe("Investigation finished. Recommend referral to the special investigations unit.");
  });

  it("closes a failed and a cancelled run in words", () => {
    expect(announcements(run([start("playbook"), { type: "failed", message: "The connection failed." }])).at(-1)).toBe(
      "Investigation stopped with an error. The connection failed.",
    );
    expect(announcements(run([start("playbook"), { type: "cancelled" }])).at(-1)).toBe("Investigation cancelled. No report was filed.");
  });
});

describe("statusLine", () => {
  const done = { type: "final", at: 9, report: { steps: 4, toolCalls: 6 } as InvestigationReport } satisfies TraceEvent;

  it("describes each state of a run", () => {
    const call: TraceEvent = { type: "tool_call", step: 1, callId: "c1", tool: "get_case", input: {}, at: 1 };
    expect(statusLine(initialTraceState("playbook"))).toBe("Ready. Nothing has run for this case yet.");
    expect(statusLine(run([start("playbook"), call]))).toBe("Investigating: 1 tool call so far.");
    expect(statusLine(run([start("playbook"), call, { type: "cancelled" }]))).toBe("Stopped by you after 1 tool call.");
    expect(statusLine(run([start("playbook"), { type: "failed", message: "x" }]))).toBe("Stopped with an error.");
    expect(statusLine(run([start("playbook"), done]))).toBe("Finished: 4 steps and 6 tool calls.");
  });
});

describe("safeLegislationUrl", () => {
  it("accepts https links on legislation.gov.uk", () => {
    expect(safeLegislationUrl("https://www.legislation.gov.uk/ukpga/2015/4/section/11")).toBe("https://www.legislation.gov.uk/ukpga/2015/4/section/11");
  });

  it("rejects other hosts, look-alikes, plain http and script URLs", () => {
    expect(safeLegislationUrl("https://example.com/ukpga/2015/4")).toBeNull();
    expect(safeLegislationUrl("https://legislation.gov.uk.evil.example/x")).toBeNull();
    expect(safeLegislationUrl("http://www.legislation.gov.uk/ukpga/2015/4")).toBeNull();
    expect(safeLegislationUrl("javascript:alert(1)")).toBeNull();
    expect(safeLegislationUrl("not a url")).toBeNull();
  });
});

describe("prettyJson", () => {
  it("indents objects and prints undefined as null", () => {
    expect(prettyJson({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(prettyJson(undefined)).toBe("null");
  });
});
