/**
 * Tool definition plumbing. A tool is a pure function over the loaded case with a zod input and
 * output schema and a one-line description. `execute` is the only entry point the executor uses:
 * it validates the input, runs the tool, validates the output and never throws.
 */
import { z } from "zod";
import type { CaseFile, Evidence, ToolName } from "../../contracts";
import type { HarnessData } from "../data";
import type { HarnessDeps } from "../deps";

export interface ToolContext {
  readonly caseFile: CaseFile;
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  /** Evidence gathered so far in this run, in call order. */
  readonly evidence: readonly Evidence[];
}

/** A failure that retrying cannot fix, such as a request for an unknown feature. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

export type ToolRun =
  | { readonly ok: true; readonly input: unknown; readonly output: unknown; readonly summary: string }
  | { readonly ok: false; readonly error: string; readonly retryable: boolean };

export interface ToolSpec<I, O> {
  readonly name: ToolName;
  /** One line, written for the model that reads it. */
  readonly description: string;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  run(input: I, ctx: ToolContext): O;
  /** One line for the trace and the evidence list. */
  summarise(output: O): string;
}

export interface Tool<I = unknown, O = unknown> extends ToolSpec<I, O> {
  execute(raw: unknown, ctx: ToolContext): ToolRun;
}

function issueList(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(input)"}: ${issue.message}`).join("; ");
}

export function defineTool<I, O>(spec: ToolSpec<I, O>): Tool<I, O> {
  return {
    ...spec,
    execute(raw, ctx) {
      const parsed = spec.input.safeParse(raw);
      if (!parsed.success) {
        return { ok: false, error: `invalid input: ${issueList(parsed.error)}`, retryable: false };
      }
      try {
        const output = spec.output.parse(spec.run(parsed.data, ctx));
        return { ok: true, input: parsed.data, output, summary: spec.summarise(output) };
      } catch (error) {
        if (error instanceof ToolError) return { ok: false, error: error.message, retryable: false };
        const detail = error instanceof z.ZodError ? `output failed its schema: ${issueList(error)}` : `the tool raised ${error instanceof Error ? error.name : "an unknown error"}`;
        return { ok: false, error: detail, retryable: true };
      }
    },
  };
}

/** Input of a tool that takes no arguments. Extra keys from a model are dropped. */
export const NoInput = z.object({});
