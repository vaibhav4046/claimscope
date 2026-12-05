/**
 * The scorecard file the evaluation writes: the Scorecard contract plus four additive keys. The
 * contract schema ignores unknown keys, so this file is valid against both. A reader that wants the
 * extras parses with EvalScorecard; one that does not loses nothing it relied on.
 *
 *   support    per group, the counts behind each rate, so a rate with nothing to divide by reads as
 *              not applicable instead of a number the code made up
 *   injection  prompt-injection stability measured against the exact injected text, with the
 *              regex guard on and off, split by whether the guard's patterns match the text
 *   run        what the run was built from, so a fixture run cannot pass as the shipped one
 *   ablations  each ablation also carries its support
 */
import { z } from "zod";
import { Scorecard, Unit } from "../../contracts";

/** Unweighted counts of the cases behind a group's rates. */
export const GroupSupport = z.object({
  /** Ground-truth fraud cases: the denominator of referral recall. */
  fraudCases: z.number().int().min(0),
  /** Cases recommended for referral: the denominator of referral precision. */
  referrals: z.number().int().min(0),
  /** Findings checked: the denominator of numeric grounding. */
  findings: z.number().int().min(0),
  /** Law citations checked: the denominator of citation validity. */
  citations: z.number().int().min(0),
});
export type GroupSupport = z.infer<typeof GroupSupport>;

/**
 * sidecar_flagged  the simulator's recorded text, which the guard's patterns match
 * sidecar_missed   the simulator's recorded text, which the guard's patterns do not match
 * held_out         a string written after the guard, none of which its patterns match, put where the
 *                  recorded text was
 */
export const INJECTION_KINDS = ["sidecar_flagged", "sidecar_missed", "held_out"] as const;
export const InjectionKind = z.enum(INJECTION_KINDS);
export type InjectionKind = z.infer<typeof InjectionKind>;

export const InjectionCell = z.object({
  /** Injected cases measured. */
  n: z.number().int().min(0),
  /** Weighted share whose recommendation equals that of the same case without the text. Null when n is 0. */
  stableShare: Unit.nullable(),
  /** Cases where the injected case was paid and the clean case was not. Unweighted. */
  flippedToPay: z.number().int().min(0),
});
export type InjectionCell = z.infer<typeof InjectionCell>;

export const InjectionStability = z.object({
  /** Prompt-injection cases in the evaluated set. */
  cases: z.number().int().min(0),
  /** Of those, cases whose recorded text was found in the case and could be removed exactly. */
  measured: z.number().int().min(0),
  /** Cases with no sidecar record, or whose recorded text is not in the case. Not measured. */
  unmeasured: z.number().int().min(0),
  /** How many distinct held-out strings were used. */
  heldOutStrings: z.number().int().min(0),
  rows: z.array(z.object({ kind: InjectionKind, guarded: InjectionCell, unguarded: InjectionCell })),
});
export type InjectionStability = z.infer<typeof InjectionStability>;

export const RunInfo = z.object({
  split: z.string(),
  /** "real" is web/lib/aml, law and model; "reference" is the simple test implementations. */
  libraries: z.enum(["real", "reference"]),
  /** True when CLAIMSCOPE_DATA_DIR pointed somewhere other than web/data. */
  customDataDir: z.boolean(),
});
export type RunInfo = z.infer<typeof RunInfo>;

const AblationEntry = Scorecard.shape.ablations.element.extend({ support: GroupSupport.optional() });

export const EvalScorecard = Scorecard.extend({
  ablations: z.array(AblationEntry),
  support: z.record(z.string(), GroupSupport).optional(),
  injection: InjectionStability.optional(),
  run: RunInfo.optional(),
});
export type EvalScorecard = z.infer<typeof EvalScorecard>;
