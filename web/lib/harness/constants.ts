/**
 * Every threshold the harness policy uses, in one place so they are easy to audit and to tune.
 * They were set by reasoning about the simulator's documented scenario thresholds, not fitted to the
 * evaluation split, so the evals measure them rather than reward them.
 */

/** A rule scenario counts as strong at or above this severity. */
export const STRONG_SCENARIO_SEVERITY = 0.6;
/** This many strong scenarios make the claim-features family strong even when the model band is lower. */
export const STRONG_SCENARIO_COUNT = 3;

/** Link kinds that tie two claims to the same real-world contact, bank account or vehicle. */
export const STRONG_LINK_KINDS = ["phone", "email", "bank", "vehicle"] as const;
/** A ring with a strong link still needs this aggregate member risk to count as a network signal. */
export const RING_SCORE_MIN = 0.5;

/** Collision lookup tolerance, as documented for the STATS19 match. */
export const COLLISION_TOLERANCE_M = 500;
export const COLLISION_TOLERANCE_DAYS = 1;

/** Share of real STATS19 cars with this many casualties or more, below which occupancy is implausible. */
export const IMPLAUSIBLE_TAIL_SHARE = 0.01;

/** Cosine similarity at which two narratives are treated as near duplicates. */
export const NEAR_DUPLICATE_SIMILARITY = 0.6;
export const MIN_FRAUD_NEAR_DUPLICATES = 2;
export const PRECEDENT_FRAUD_SHARE_MIN = 0.6;

/** refer_siu needs this many strong signal families (partly correlated, see signals.ts). */
export const MIN_STRONG_FAMILIES_FOR_REFERRAL = 2;

/**
 * Per-phase budgets (the llm planner is one phase, the playbook another) and ceilings across all
 * phases. Without the ceilings a failed model attempt followed by the playbook fallback could spend
 * both budgets in full; with them the fallback can add at most 8 steps and 8 tool calls.
 */
export const DEFAULT_LIMITS = { maxSteps: 12, maxToolCalls: 16, maxTotalSteps: 20, maxTotalToolCalls: 24 } as const;
