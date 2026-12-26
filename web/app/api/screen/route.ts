import { screenName } from "@/lib/aml";
import { ScreenRequest } from "@/lib/contracts";
import { createRateLimiter, enforceRateLimit, HttpError, json, jsonError, readJson } from "@/lib/http/guard";
import { log } from "@/lib/obs/log";
import { observed } from "@/lib/obs/http";

/** A screen request is a short name plus two optional fields; 2 KB leaves room for long names. */
const MAX_BODY_BYTES = 2048;
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** Screen one payee against the UK and OFAC sanctions lists. */
export const POST = observed("/api/screen", async (request, traceId) => {
  try {
    enforceRateLimit(request, limiter);
    const body = await readJson(request, ScreenRequest, MAX_BODY_BYTES);
    return json(screenName(body));
  } catch (error) {
    if (!(error instanceof HttpError)) log("error", "screen failed", { trace_id: traceId, error: String(error).slice(0, 300) });
    return jsonError(error);
  }
});
