import { z } from "zod";
import { IsoDate, IsoDateTime, Unit } from "./common";

export const SANCTION_LISTS = ["UK", "OFAC"] as const;
export const SanctionList = z.enum(SANCTION_LISTS);
export type SanctionList = z.infer<typeof SanctionList>;

export const EntityType = z.enum(["person", "organisation", "vessel", "aircraft", "unknown"]);
export type EntityType = z.infer<typeof EntityType>;

export const NameKind = z.enum(["primary", "alias", "weak_alias", "original_script"]);

export const SanctionName = z.object({
  value: z.string(),
  /** Output of the shared normaliser. The query side must use the exact same function. */
  normalised: z.string(),
  kind: NameKind,
});

export const SanctionsEntry = z.object({
  /** Stable id such as "UK:RUS1234" or "OFAC:12345". */
  id: z.string(),
  list: SanctionList,
  type: EntityType,
  primaryName: z.string(),
  names: z.array(SanctionName).min(1),
  dobYears: z.array(z.number().int()),
  /** ISO 3166 alpha-2 where known, otherwise the source string uppercased. */
  countries: z.array(z.string()),
  programs: z.array(z.string()),
  designatedOn: IsoDate.nullable(),
  sourceUrl: z.url(),
});
export type SanctionsEntry = z.infer<typeof SanctionsEntry>;

export const SanctionsIndex = z.object({
  version: z.string(),
  builtAt: IsoDateTime,
  lists: z.array(
    z.object({
      id: SanctionList,
      name: z.string(),
      asOf: IsoDate,
      entryCount: z.number().int(),
      url: z.url(),
      licence: z.string(),
    }),
  ),
  entries: z.array(SanctionsEntry),
});
export type SanctionsIndex = z.infer<typeof SanctionsIndex>;

export const ScreenRequest = z.object({
  name: z.string().min(2).max(200),
  dobYear: z.number().int().min(1900).max(2100).optional(),
  country: z.string().length(2).optional(),
  type: EntityType.optional(),
});
export type ScreenRequest = z.infer<typeof ScreenRequest>;

export const ScreenMatch = z.object({
  entryId: z.string(),
  list: SanctionList,
  primaryName: z.string(),
  matchedName: z.string(),
  matchedKind: NameKind,
  /** Final score after secondary identifiers, 0 to 1. */
  score: Unit,
  reasons: z.object({
    nameScore: Unit,
    dobMatch: z.boolean().nullable(),
    countryMatch: z.boolean().nullable(),
  }),
  type: EntityType,
  programs: z.array(z.string()),
  designatedOn: IsoDate.nullable(),
  sourceUrl: z.url(),
});
export type ScreenMatch = z.infer<typeof ScreenMatch>;

export const ScreenResult = z.object({
  decision: z.enum(["clear", "review", "hit"]),
  topScore: Unit,
  matches: z.array(ScreenMatch).max(10),
  thresholds: z.object({ review: Unit, hit: Unit }),
});
export type ScreenResult = z.infer<typeof ScreenResult>;
