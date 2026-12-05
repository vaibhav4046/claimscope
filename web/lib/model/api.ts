/**
 * Wire format of POST /api/score. Kept free of node imports so a client component can import the
 * schemas and types without pulling the model loader into the browser bundle.
 */
import { z } from "zod";
import { ScoreResult } from "@/lib/contracts";

/** The model has at most 45 features, so a what-if never needs more overrides than that. */
export const MAX_OVERRIDES = 45;
const MAX_FEATURE_NAME_LENGTH = 64;

/**
 * Not z.record: zod's record parser silently drops a "__proto__" key, which would turn a requested
 * override into a no-op. Keeping every key lets the route reject such a name as an unknown feature.
 */
function isOverrideMap(value: unknown): value is Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= MAX_OVERRIDES &&
    entries.every(
      ([name, replacement]) =>
        name.length <= MAX_FEATURE_NAME_LENGTH && typeof replacement === "number" && Number.isFinite(replacement),
    )
  );
}

export const ScoreRequest = z.object({
  caseId: z.string().regex(/^CLM-\d{6}$/),
  /** Feature name to replacement value. Names are checked against the model by the route. */
  overrides: z
    .custom<Record<string, number>>(isOverrideMap, `overrides must map at most ${MAX_OVERRIDES} feature names to finite numbers`)
    .optional(),
});
export type ScoreRequest = z.infer<typeof ScoreRequest>;

export const ScoreResponse = z.object({
  caseId: z.string(),
  /** The case's stored feature vector, scored as is. */
  baseline: ScoreResult,
  /** The same vector with the overrides applied, or null when no override was sent. */
  whatIf: ScoreResult.nullable(),
  /** Names of the overridden features, in request order. Empty when whatIf is null. */
  overridden: z.array(z.string()),
  modelVersion: z.string(),
});
export type ScoreResponse = z.infer<typeof ScoreResponse>;
