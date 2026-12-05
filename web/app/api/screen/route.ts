import { screenName } from "@/lib/aml";
import { ScreenRequest } from "@/lib/contracts";
import { createRateLimiter, enforceRateLimit, json, jsonError, readJson } from "@/lib/http/guard";

/** A screen request is a short name plus two optional fields; 2 KB leaves room for long names. */
const MAX_BODY_BYTES = 2048;
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** Screen one payee against the UK and OFAC sanctions lists. */
export async function POST(request: Request): Promise<Response> {
  try {
    enforceRateLimit(request, limiter);
    const body = await readJson(request, ScreenRequest, MAX_BODY_BYTES);
    return json(screenName(body));
  } catch (error) {
    return jsonError(error);
  }
}
