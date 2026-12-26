/**
 * The /api/investigate handler: validate, rate limit, find the case, then stream the investigation
 * as newline-delimited JSON, one TraceEvent per line. It lives here, not in the route file, because
 * a Next route file may export only HTTP methods.
 *
 * Asking for the llm planner costs money, so it passes two more gates than the playbook: a tighter
 * per-client rate limit (429 when exceeded), and a per-instance daily cap on model investigations
 * (when spent, the run silently uses the playbook and the trace says why). A client that disconnects
 * cancels the run, which stops the model request and every later step.
 */
import { InvestigateRequest, type Planner, type TraceEvent } from "../contracts";
import { enforceRateLimit, HttpError, jsonError, readJson, type RateLimiter } from "../http/guard";
import type { DailyCap } from "./llm-budget";
import { investigate, type LlmChoice } from "./run";
import type { HarnessRuntime } from "./runtime";

/** The body is a case id and a planner name; 1 KB is far more than that needs. */
export const MAX_BODY_BYTES = 1024;

export const NDJSON_HEADERS = {
  "content-type": "application/x-ndjson; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} as const;

export interface InvestigateHandlerOptions {
  /** Every request. */
  readonly limiter: RateLimiter;
  /** Requests that will use a language model, on top of `limiter`. */
  readonly llmLimiter: RateLimiter;
  readonly llmBudget: DailyCap;
  readonly runtime: () => Promise<HarnessRuntime>;
  /** Sees every trace event, for logs and metrics. */
  readonly observe?: (event: TraceEvent) => void;
}

async function loadRuntime(provider: InvestigateHandlerOptions["runtime"]): Promise<HarnessRuntime> {
  try {
    return await provider();
  } catch (error) {
    console.error("investigate: the harness runtime could not be built", error);
    throw new HttpError(503, "the analysis data or libraries are not available on this server");
  }
}

/** The model choice for this request: the runtime's, unless the request is over a spend gate. */
function llmFor(request: Request, planner: Planner, choice: LlmChoice, options: InvestigateHandlerOptions): LlmChoice {
  if (planner !== "llm" || choice.kind !== "ready") return choice;
  enforceRateLimit(request, options.llmLimiter);
  if (options.llmBudget.take()) return choice;
  return { kind: "unavailable", reason: "this server's daily limit on model investigations is reached" };
}

function ndjsonStream(
  run: (emit: (event: TraceEvent) => void, signal: AbortSignal) => Promise<unknown>,
  clientSignal: AbortSignal,
  observe: (event: TraceEvent) => void = () => undefined,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const stop = new AbortController();
  let open = true;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TraceEvent): void => {
        observe(event);
        if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        await run(emit, AbortSignal.any([clientSignal, stop.signal]));
      } catch (error) {
        console.error("investigate: the run failed after streaming began", error);
      } finally {
        if (open) controller.close();
      }
    },
    cancel() {
      open = false;
      stop.abort();
    },
  });
}

export async function handleInvestigate(request: Request, options: InvestigateHandlerOptions): Promise<Response> {
  try {
    enforceRateLimit(request, options.limiter);
    const body = await readJson(request, InvestigateRequest, MAX_BODY_BYTES);
    const runtime = await loadRuntime(options.runtime);
    const caseFile = runtime.data.getCase(body.caseId);
    if (caseFile === undefined) throw new HttpError(404, "unknown case");
    const llm = llmFor(request, body.planner, runtime.llm, options);
    const stream = ndjsonStream(
      (emit, signal) => investigate({ caseFile, deps: runtime.deps, data: runtime.data, planner: body.planner, llm, emit, signal }),
      request.signal,
      options.observe,
    );
    return new Response(stream, { status: 200, headers: NDJSON_HEADERS });
  } catch (error) {
    return jsonError(error);
  }
}
