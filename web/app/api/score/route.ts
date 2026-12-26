import { getCase } from "@/lib/data";
import { createRateLimiter, enforceRateLimit, HttpError, json, jsonError, readJson } from "@/lib/http/guard";
import { loadModel } from "@/lib/model";
import { ScoreRequest, type ScoreResponse } from "@/lib/model/api";
import { observed } from "@/lib/obs/http";

/** 45 overrides with long names and full-precision numbers still fit in 4 KB. */
const MAX_BODY_BYTES = 4096;
/** Looser than the other routes because the what-if panel scores as the user moves a control. */
const MAX_REQUESTS_PER_MINUTE = 60;
const ONE_MINUTE_MS = 60_000;

const limiter = createRateLimiter({ limit: MAX_REQUESTS_PER_MINUTE, windowMs: ONE_MINUTE_MS });

/** Score a stored case, and optionally the same case with some features overridden, for what-if. */
export const POST = observed("/api/score", async (request) => {
  try {
    enforceRateLimit(request, limiter);
    const { caseId, overrides = {} } = await readJson(request, ScoreRequest, MAX_BODY_BYTES);
    const claim = getCase(caseId);
    if (claim === undefined) throw new HttpError(404, "case not found");
    const model = loadModel();
    const overridden = Object.keys(overrides);
    const unknown = overridden.filter((name) => !model.hasFeature(name));
    if (unknown.length > 0) throw new HttpError(422, `unknown feature: ${unknown.join(", ")}`);
    const reply: ScoreResponse = {
      caseId,
      baseline: model.score(claim.features),
      whatIf: overridden.length > 0 ? model.score({ ...claim.features, ...overrides }) : null,
      overridden,
      modelVersion: model.version,
    };
    return json(reply);
  } catch (error) {
    if (!(error instanceof HttpError)) console.error("score failed", error);
    return jsonError(error);
  }
});
