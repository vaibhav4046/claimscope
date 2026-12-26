import type { z } from "zod";
import { rateLimitKey } from "./client-key";

/** Error that maps cleanly onto an HTTP response. Everything else becomes a generic 500. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = "HttpError";
  }
}

const DEFAULT_MAX_BYTES = 8 * 1024;

/**
 * Reads the body as UTF-8 text, counting bytes as they arrive. The stream is cancelled as soon as
 * the cap is crossed, so an oversize chunked body is never buffered past the cap plus one chunk.
 */
async function readCappedText(request: Request, maxBytes: number): Promise<string> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    received += value.byteLength;
    if (received > maxBytes) {
      // A failed cancel changes nothing for the caller, who gets the 413 either way.
      reader.cancel().catch(() => undefined);
      throw new HttpError(413, "request body too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Parse and validate a JSON request body. The size cap applies to the bytes actually read,
 * not only to the Content-Length header, which a client can omit or understate.
 */
export async function readJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes: number = DEFAULT_MAX_BYTES,
): Promise<T> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "content-type must be application/json");
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "request body too large");
  }
  const raw = await readCappedText(request, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "body is not valid JSON");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const paths = result.error.issues.map((issue) => issue.path.join(".") || "(root)");
    throw new HttpError(422, `invalid fields: ${[...new Set(paths)].join(", ")}`);
  }
  return result.data;
}

export interface RateLimitOptions {
  readonly limit: number;
  readonly windowMs: number;
}

export interface RateLimiter {
  check(key: string, now?: number): { allowed: boolean; retryAfterSec: number };
}

const MAX_TRACKED_KEYS = 10_000;

/**
 * Fixed-window counter held in memory.
 * ponytail: state is per serverless instance, so the real limit is looser under load.
 * Move to a shared store (Redis, KV) if abuse appears.
 */
export function createRateLimiter({ limit, windowMs }: RateLimitOptions): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    check(key, now = Date.now()) {
      if (windows.size >= MAX_TRACKED_KEYS) {
        for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
        if (windows.size >= MAX_TRACKED_KEYS) windows.clear();
      }
      const current = windows.get(key);
      if (!current || now - current.start >= windowMs) {
        windows.set(key, { start: now, count: 1 });
        return { allowed: true, retryAfterSec: 0 };
      }
      current.count += 1;
      if (current.count <= limit) return { allowed: true, retryAfterSec: 0 };
      return { allowed: false, retryAfterSec: Math.ceil((current.start + windowMs - now) / 1000) };
    },
  };
}

/**
 * Rate-limit key: the first x-forwarded-for hop, with IPv6 collapsed to its /64.
 *
 * What this does and does not protect. On Vercel the platform sets x-forwarded-for itself and
 * replaces whatever the client sent, so the first hop is the connecting address. On any other
 * host (a self-hosted `next start` with no trusted proxy in front) a client can write that header
 * and mint a fresh key per request, so there the limiter is not a defence. Even on Vercel there
 * are two ceilings: counters live in one serverless instance (see createRateLimiter), and a
 * client that owns many IPv6 /64 prefixes or many IPv4 addresses gets one allowance per address.
 * The /64 collapse only closes the cheap case of rotating addresses inside a single prefix.
 * A missing header, or a value that is not an IP literal, shares one "unknown" bucket.
 *
 * Behind a load balancer that appends to the header, such as an AWS ALB, the first hop is whatever
 * the client wrote. Set CLAIMSCOPE_TRUSTED_PROXY_HOPS to the number of proxies in front (1 for an
 * ALB) and the address is counted from the end, where only those proxies can write.
 */
export function clientKey(request: Request, trustedHops = Number(process.env.CLAIMSCOPE_TRUSTED_PROXY_HOPS)): string {
  const entries = request.headers.get("x-forwarded-for")?.split(",") ?? [];
  return rateLimitKey(Number.isInteger(trustedHops) && trustedHops >= 1 ? entries.at(-trustedHops) : entries[0]);
}

export function enforceRateLimit(request: Request, limiter: RateLimiter): void {
  const verdict = limiter.check(clientKey(request));
  if (!verdict.allowed) {
    throw new HttpError(429, "rate limit exceeded", { "retry-after": String(verdict.retryAfterSec) });
  }
}

const NO_STORE = { "cache-control": "no-store" } as const;

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: NO_STORE });
}

/** Maps any thrown value to a response without leaking messages or stacks of unexpected errors. */
export function jsonError(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json(
      { error: error.message },
      { status: error.status, headers: { ...NO_STORE, ...error.headers } },
    );
  }
  return Response.json({ error: "internal error" }, { status: 500, headers: NO_STORE });
}
