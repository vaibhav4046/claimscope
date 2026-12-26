import { createRateLimiter, enforceRateLimit, HttpError, json, jsonError, readJson } from "@/lib/http/guard";
import { searchLawDetailed } from "@/lib/law";
import { LawSearchRequest } from "@/lib/law/api";
import { observed } from "@/lib/obs/http";

const MAX_BODY_BYTES = 1024;
const MAX_REQUESTS_PER_MINUTE = 30;
const ONE_MINUTE_MS = 60_000;

const limiter = createRateLimiter({ limit: MAX_REQUESTS_PER_MINUTE, windowMs: ONE_MINUTE_MS });

/** Statute search for the harness's search_law tool and for the in-browser demo. */
export const POST = observed("/api/law", async (request) => {
  try {
    enforceRateLimit(request, limiter);
    const { query, k } = await readJson(request, LawSearchRequest, MAX_BODY_BYTES);
    const { hits, abstained } = searchLawDetailed(query, k);
    return json({ hits, abstained });
  } catch (error) {
    if (!(error instanceof HttpError)) console.error("law search failed", error);
    return jsonError(error);
  }
});
