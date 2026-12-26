/**
 * The local-model path over real HTTP: a fake OpenAI-compatible server on loopback asks for the
 * mandatory tools, then answers in text. No key and no network are involved.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerFromText } from "../lib/harness/llm";
import { resolveLlm } from "../lib/harness/llm-config";
import { mandatoryTools } from "../lib/harness/mandatory";
import { findCase, loadFixtures, runTraced } from "./fixtures/harness-support";

loadFixtures();
// Honest and plain, so no unrequested check (such as similar claims) would change the decision.
const claim = findCase(
  (c) => !c.truth.isFraud && c.truth.trap === null && c.ringId === null && !(c.claimType === "third_party_injury" && c.policeAttendedClaimed),
  "a plain honest claim",
);

let server: Server;
let baseURL = "";
let answer = "";
const bodies: Array<{ messages: Array<{ role: string; content: unknown }>; chat_template_kwargs?: unknown }> = [];

const completion = (message: Record<string, unknown>, finish: string) => ({
  id: "cmpl-1",
  object: "chat.completion",
  created: 0,
  model: "fake",
  choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason: finish }],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
});

beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = JSON.parse(raw);
      bodies.push(body);
      const called = body.messages.some((m: { role: string }) => m.role === "tool");
      const calls = mandatoryTools(claim).map((name, i) => ({
        id: `c${i}`,
        type: "function",
        function: { name, arguments: name === "get_case" ? JSON.stringify({ caseId: claim.id }) : "{}" },
      }));
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(called ? completion({ content: answer }, "stop") : completion({ content: null, tool_calls: calls }, "tool_calls")));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => new Promise<void>((done) => server.close(() => done())));

describe("a local OpenAI-compatible model", () => {
  it("runs the tools it asks for, and its answer is held to the policy", async () => {
    const expected = (await runTraced(claim)).report.recommendation;
    const llm = await resolveLlm({ CLAIMSCOPE_LLM_BASE_URL: baseURL, CLAIMSCOPE_LLM_MODEL: "fake" });

    answer = `<think>checking</think> {"recommendation": "${expected}", "note": ""}`;
    const { report } = await runTraced(claim, { planner: "llm", llm });
    expect(report.planner).toBe("llm");
    expect(report.model).toBe("fake");
    expect(report.recommendation).toBe(expected);
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });

    answer = `{"recommendation": "${expected === "pay" ? "refer_siu" : "pay"}", "note": ""}`;
    const rejected = await runTraced(claim, { planner: "llm", llm });
    expect(rejected.report.planner).toBe("playbook");
    expect(rejected.report.recommendation).toBe(expected);
  });
});

describe("answerFromText", () => {
  it("takes the last valid object and ignores reasoning and other braces", () => {
    const text = '<think>{"recommendation": "pay", "note": "x"}</think> I saw {a brace}. {"recommendation": "request_info", "note": "{ok}"}';
    expect(answerFromText(text)).toEqual({ recommendation: "request_info", note: "{ok}" });
  });

  it("throws when there is no valid answer", () => {
    for (const text of ["", "no json", '{"recommendation": "deny", "note": ""}', "}{"]) expect(() => answerFromText(text)).toThrow();
  });
});
