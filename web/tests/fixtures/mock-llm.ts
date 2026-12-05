/**
 * Scripted language models for the LLM planner tests, built on the AI SDK's own mock model. No
 * network and no key: a script says which tools the "model" calls and what it finally answers.
 */
import { MockLanguageModelV4 } from "ai/test";
import type { InvestigationReport, TraceEvent } from "../../lib/contracts";
import type { LlmAnswer } from "../../lib/harness/llm";

type GenerateResult = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

const usage: GenerateResult["usage"] = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

export interface ScriptedCall {
  readonly name: string;
  readonly input: unknown;
}

export function toolStep(calls: readonly ScriptedCall[], text = ""): GenerateResult {
  const content: GenerateResult["content"] = [
    ...(text === "" ? [] : [{ type: "text" as const, text }]),
    ...calls.map((call, i) => ({
      type: "tool-call" as const,
      toolCallId: `call-${i}-${call.name}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
  ];
  return { content, finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] };
}

export function answerStep(answer: unknown): GenerateResult {
  const text = typeof answer === "string" ? answer : JSON.stringify(answer);
  return { content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
}

/** The tool calls a run made, read back from its trace, so a script can replay the same calls. */
export function callsFrom(events: readonly TraceEvent[]): ScriptedCall[] {
  return events.flatMap((e) => (e.type === "tool_call" ? [{ name: e.tool, input: e.input }] : []));
}

/** The structured answer that agrees with the report the playbook wrote from the same evidence. */
export function answerFrom(report: InvestigationReport, note = ""): LlmAnswer {
  return { recommendation: report.recommendation, note };
}

export function scriptedModel(steps: readonly GenerateResult[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({ modelId: "mock-investigator", doGenerate: [...steps] });
}

export function failingModel(error: Error): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: "mock-investigator",
    doGenerate: async () => {
      throw error;
    },
  });
}
