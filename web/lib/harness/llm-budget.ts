/**
 * A per-instance daily cap on language-model investigations. One call here is one LLM-planned
 * investigation, which makes at most (step budget + 2) model requests of at most MAX_OUTPUT_TOKENS
 * tokens each, so the cap bounds the daily spend of one server instance.
 *
 * ponytail: the count lives in memory, per instance and per UTC day, so the real ceiling is the cap
 * times the number of warm instances and it resets on a cold start. The real controls are a Vercel
 * WAF rate rule on /api/investigate and a spend budget on the AI Gateway; this only stops one
 * instance from running away. Move the count to a shared store if those are not enough.
 */
import type { Env } from "./llm-config";

export const DEFAULT_DAILY_CALL_CAP = 200;

export interface DailyCap {
  /** Reserve one call. False once the day's cap is spent. */
  take(now?: number): boolean;
}

const MS_PER_DAY = 86_400_000;

export function createDailyCap(cap: number): DailyCap {
  let day = Math.floor(Date.now() / MS_PER_DAY);
  let used = 0;
  return {
    take(now = Date.now()) {
      const today = Math.floor(now / MS_PER_DAY);
      if (today !== day) {
        day = today;
        used = 0;
      }
      if (used >= cap) return false;
      used += 1;
      return true;
    },
  };
}

/** LLM_DAILY_CALL_CAP as a whole number (0 turns the model off); anything else means the default. */
export function dailyCapFromEnv(env: Env = process.env): number {
  const raw = env.LLM_DAILY_CALL_CAP?.trim() ?? "";
  return /^\d{1,6}$/.test(raw) ? Number(raw) : DEFAULT_DAILY_CALL_CAP;
}
