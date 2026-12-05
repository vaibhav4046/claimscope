import { z } from "zod";
import { SanctionsIndex, Unit } from "@/lib/contracts";

/**
 * Matcher settings stored under "matcher" in sanctions_index.json. The Python benchmark tunes
 * them; this runtime only reads them. The base SanctionsIndex contract does not know the key,
 * so the loader validates it with this extension (unknown keys are ignored by the contract
 * test, which keeps the artifact valid against both).
 */
export const MatcherConfig = z.object({
  weights: z.object({ jaroWinkler: Unit, coverage: Unit, trigram: Unit }),
  weakAliasFactor: Unit,
  adjustments: z.object({
    dobAgree: Unit,
    dobDisagree: Unit,
    countryAgree: Unit,
    countryDisagree: Unit,
  }),
  thresholds: z.object({ review: Unit, hit: Unit }),
  candidates: z.object({
    limit: z.number().int().positive(),
    minDice: Unit,
    rareTokenDf: z.number().int().nonnegative(),
  }),
});
export type MatcherConfig = z.infer<typeof MatcherConfig>;

export const SanctionsData = SanctionsIndex.extend({ matcher: MatcherConfig });
export type SanctionsData = z.infer<typeof SanctionsData>;
