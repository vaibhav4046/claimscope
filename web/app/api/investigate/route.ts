import { createRateLimiter } from "@/lib/http/guard";
import { createDailyCap, dailyCapFromEnv } from "@/lib/harness/llm-budget";
import { getRuntime } from "@/lib/harness/runtime";
import { handleInvestigate } from "@/lib/harness/stream";
import { observed } from "@/lib/obs/http";
import { investigationObserver } from "@/lib/obs/investigation";

/** An investigation can call a model, so it is limited tighter than the other endpoints. */
const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

/**
 * Requests for the llm planner spend money, so they pass a tighter limit as well.
 * ponytail: both limits and the daily cap (LLM_DAILY_CALL_CAP, default 200) are per server
 * instance, so the real ceiling is their value times the warm instances. The real controls are a
 * Vercel WAF rate rule on this route and a spend budget on the AI Gateway.
 */
const llmLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
const llmBudget = createDailyCap(dailyCapFromEnv());

// The investigation can run for tens of seconds when a language model plans it.
export const maxDuration = 60;

/** Investigate one claim and stream the trace as newline-delimited JSON. */
export const POST = observed("/api/investigate", (request, traceId) =>
  handleInvestigate(request, { limiter, llmLimiter, llmBudget, runtime: getRuntime, observe: investigationObserver(traceId) }),
);
