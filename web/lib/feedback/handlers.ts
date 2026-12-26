/** The /api/feedback handlers. They live outside the route files so tests can pass their own store. */
import { FeedbackDecision, FeedbackSubmission } from "../contracts/feedback";
import { getCase } from "../data";
import { createRateLimiter, enforceRateLimit, HttpError, json, jsonError, readJson, type RateLimiter } from "../http/guard";
import { log } from "../obs/log";
import { count } from "../obs/metrics";
import { mayReview } from "./access";
import { fileStore, feedbackDir, type FeedbackStore } from "./store";

const MAX_BODY_BYTES = 4096;

export interface FeedbackOptions {
  readonly store: () => FeedbackStore | null;
  readonly caseExists: (id: string) => boolean;
  readonly limiter: RateLimiter;
  readonly mayReview: (request: Request) => boolean;
}

export const defaultFeedbackOptions: FeedbackOptions = {
  store: () => {
    const dir = feedbackDir();
    return dir === null ? null : fileStore(dir);
  },
  caseExists: (id) => getCase(id) !== undefined,
  limiter: createRateLimiter({ limit: 30, windowMs: 60_000 }),
  mayReview,
};

function queue(options: FeedbackOptions): FeedbackStore {
  const store = options.store();
  if (store === null) throw new HttpError(503, "this server keeps no review queue");
  return store;
}

function failed(error: unknown): Response {
  if (!(error instanceof HttpError)) log("error", "feedback failed", { error: String(error).slice(0, 300) });
  return jsonError(error);
}

export async function submitFeedback(request: Request, options = defaultFeedbackOptions): Promise<Response> {
  try {
    enforceRateLimit(request, options.limiter);
    const submission = await readJson(request, FeedbackSubmission, MAX_BODY_BYTES);
    if (!options.caseExists(submission.caseId)) throw new HttpError(404, "unknown case");
    const item = queue(options).submit(submission);
    if (item === null) throw new HttpError(503, "the review queue is full");
    count("claimscope_feedback_total", { kind: item.kind, verdict: item.kind === "finding" ? item.verdict : item.outcome });
    return json(item, 201);
  } catch (error) {
    return failed(error);
  }
}

function requireReviewer(request: Request, options: FeedbackOptions): void {
  enforceRateLimit(request, options.limiter);
  if (!options.mayReview(request)) throw new HttpError(401, "a reviewer token is needed");
}

export function listFeedback(request: Request, options = defaultFeedbackOptions): Response {
  try {
    requireReviewer(request, options);
    return json({ items: queue(options).list().reverse() });
  } catch (error) {
    return failed(error);
  }
}

export async function decideFeedback(request: Request, options = defaultFeedbackOptions): Promise<Response> {
  try {
    requireReviewer(request, options);
    const decision = await readJson(request, FeedbackDecision, MAX_BODY_BYTES);
    const item = queue(options).decide(decision);
    if (item === undefined) throw new HttpError(404, "no such item");
    return json(item);
  } catch (error) {
    return failed(error);
  }
}
