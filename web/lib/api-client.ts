import { z } from "zod";
import {
  LawHit,
  ScoreResult,
  ScreenResult,
  TraceEvent,
  type InvestigateRequest,
  type ScreenRequest,
} from "@/lib/contracts";
import { ScoreResponse } from "@/lib/model/api";
import { parseJsonLine, splitNdjson } from "@/lib/ndjson";

/**
 * Browser-side client for the four POST routes. Every response is validated against the shared
 * contracts, so a route that drifts from its contract fails loudly here instead of rendering nonsense.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfterSec: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Plain-English line for the interface. */
  get userMessage(): string {
    if (this.status === 429) {
      const wait = this.retryAfterSec ? ` Try again in ${this.retryAfterSec} seconds.` : " Try again shortly.";
      return `Too many requests from this connection.${wait}`;
    }
    if (this.status === 413) return "That request was too large. Shorten the input and try again.";
    if (this.status === 422) return `The server rejected the input: ${this.message}`;
    if (this.status === 0) return this.message;
    return "The server could not complete the request. Nothing was changed.";
  }
}

const ErrorBody = z.object({ error: z.string() });

async function post(url: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, application/x-ndjson" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    throw new ApiError(0, "The connection failed. Check your network and try again.");
  }
  if (response.ok) return response;
  const parsed = ErrorBody.safeParse(await response.json().catch(() => null));
  const retry = Number(response.headers.get("retry-after"));
  throw new ApiError(
    response.status,
    parsed.success ? parsed.data.error : response.statusText,
    Number.isFinite(retry) && retry > 0 ? retry : null,
  );
}

async function postForJson<T>(url: string, body: unknown, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  const response = await post(url, body, signal);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError(0, `The server answered ${url} in an unexpected shape.`);
  return parsed.data;
}

/** The edited score. The route answers null only when no override was sent, which the panel never does. */
export function whatIfOf(response: ScoreResponse): ScoreResult {
  if (response.whatIf === null) throw new ApiError(0, "The server returned no edited score.");
  return response.whatIf;
}

export async function scoreWithOverrides(
  caseId: string,
  overrides: Readonly<Record<string, number>>,
  signal?: AbortSignal,
): Promise<ScoreResult> {
  return whatIfOf(await postForJson("/api/score", { caseId, overrides }, ScoreResponse, signal));
}

export function screenName(request: ScreenRequest, signal?: AbortSignal): Promise<ScreenResult> {
  return postForJson("/api/screen", request, ScreenResult, signal);
}

/** The law route may answer with a bare array or wrap it. Both shapes are accepted. */
const LawResponse = z
  .union([z.array(LawHit), z.object({ hits: z.array(LawHit) }), z.object({ results: z.array(LawHit) })])
  .transform((value) => (Array.isArray(value) ? value : "hits" in value ? value.hits : value.results));

export function searchLaw(query: string, k: number, signal?: AbortSignal): Promise<LawHit[]> {
  return postForJson("/api/law", { query, k }, LawResponse, signal);
}

/**
 * Streams an investigation. Each validated TraceEvent is handed to `onEvent` as it arrives, so the
 * timeline can draw step by step. Resolves when the stream ends.
 */
export async function streamInvestigation(
  request: InvestigateRequest,
  onEvent: (event: TraceEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await post("/api/investigate", request, signal);
  if (!response.body) throw new ApiError(0, "The server sent no stream.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    const step = splitNdjson(done ? `${rest}\n` : rest + value);
    rest = step.rest;
    for (const line of step.lines) {
      const json = parseJsonLine(line);
      const event = json.ok ? TraceEvent.safeParse(json.value) : null;
      if (!event?.success) throw new ApiError(0, "The investigation stream contained an unreadable event.");
      onEvent(event.data);
    }
    if (done) return;
  }
}
