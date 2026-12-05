/**
 * ring_report and screen_payee: what the claim shares with other claims, and who is being paid.
 */
import { z } from "zod";
import { EntityType, SanctionList, Unit, type CaseFile, type ScreenMatch, type ScreenRequest } from "../../contracts";
import { STRONG_LINK_KINDS } from "../constants";
import { fmtNum, fmtPct } from "../numfmt";
import { defineTool, NoInput, ToolError } from "./types";

const MAX_OTHER_MEMBERS = 10;

export const RingOutput = z.object({
  inRing: z.boolean(),
  ringId: z.string().nullable(),
  size: z.number().int(),
  totalClaimed: z.number(),
  /** Ring-level risk, 0 to 1. */
  score: Unit,
  weakLinksOnly: z.boolean(),
  /** Shared entities of each kind that connect two or more claims. */
  linkSummary: z.record(z.string(), z.number().int()),
  /** Shared phones, emails, banks and vehicles. Addresses and suppliers are not counted here. */
  strongLinkCount: z.number().int(),
  otherMembers: z.array(z.string()).max(MAX_OTHER_MEMBERS),
});
export type RingOutput = z.infer<typeof RingOutput>;

export const ringReportTool = defineTool({
  name: "ring_report",
  description: "Describe the network of linked claims this claim belongs to, if any, and how strong the links are.",
  input: NoInput,
  output: RingOutput,
  run(_input, { caseFile: c, data }): RingOutput {
    if (c.ringId === null) {
      return { inRing: false, ringId: null, size: 0, totalClaimed: 0, score: 0, weakLinksOnly: false, linkSummary: {}, strongLinkCount: 0, otherMembers: [] };
    }
    const ring = data.getRing(c.ringId);
    if (ring === undefined) throw new ToolError(`${c.ringId} is not in the rings artifact`);
    const strongLinkCount = STRONG_LINK_KINDS.reduce((sum, kind) => sum + (ring.linkSummary[kind] ?? 0), 0);
    return {
      inRing: true,
      ringId: ring.id,
      size: ring.size,
      totalClaimed: ring.totalClaimed,
      score: ring.score,
      weakLinksOnly: ring.weakLinksOnly,
      linkSummary: ring.linkSummary,
      strongLinkCount,
      otherMembers: ring.claimIds.filter((id) => id !== c.id).slice(0, MAX_OTHER_MEMBERS),
    };
  },
  summarise: (o) =>
    o.inRing
      ? `${o.ringId}: ${o.size} claims, ring risk ${fmtPct(o.score)}, ${o.strongLinkCount} strong link(s)${o.weakLinksOnly ? ", weak links only" : ""}`
      : "not linked to any other claim",
});

/**
 * What to screen. The claimant's date of birth only applies when the payee is the claimant;
 * a business payee is screened as an organisation.
 *
 * No country is sent. The case records where the claimant lives (a UK postcode district), not
 * their nationality, and a sanctions entry lists nationality and other countries. Treating the
 * postcode as the claimant's country made every listed person who is not British "contradict" the
 * claimant, and downgraded a true hit to a name collision. A country is only evidence when the
 * claim records the claimant's own.
 */
export function payeeRequest(c: CaseFile): ScreenRequest {
  const isClaimant = c.payeeName.trim().toLowerCase() === c.claimant.name.trim().toLowerCase();
  const base: ScreenRequest = { name: c.payeeName, type: isClaimant ? "person" : "organisation" };
  if (isClaimant && c.claimant.dobYear !== null) base.dobYear = c.claimant.dobYear;
  return base;
}

export const SCREEN_ASSESSMENTS = ["clear", "confirmed_hit", "name_collision", "unresolved_review"] as const;

const MatchOutput = z.object({
  entryId: z.string(),
  list: SanctionList,
  primaryName: z.string(),
  matchedName: z.string(),
  score: Unit,
  nameScore: Unit,
  dobMatch: z.boolean().nullable(),
  countryMatch: z.boolean().nullable(),
  programs: z.array(z.string()),
});

export const ScreenOutput = z.object({
  request: z.object({
    name: z.string(),
    dobYear: z.number().int().optional(),
    country: z.string().optional(),
    type: EntityType.optional(),
  }),
  decision: z.enum(["clear", "review", "hit"]),
  topScore: Unit,
  thresholds: z.object({ review: Unit, hit: Unit }),
  matches: z.array(MatchOutput).max(3),
  assessment: z.enum(SCREEN_ASSESSMENTS),
  /** Why the assessment follows from the matches. */
  basis: z.string(),
});
export type ScreenOutput = z.infer<typeof ScreenOutput>;

const contradicts = (m: ScreenMatch): boolean => m.reasons.dobMatch === false || m.reasons.countryMatch === false;

/**
 * A hit is confirmed only when no secondary identifier contradicts it. A name match whose date of
 * birth or country differs is a name collision: recorded, never counted as a sanctions signal.
 */
export function assessMatches(
  matches: readonly ScreenMatch[],
  thresholds: { review: number; hit: number },
): { assessment: ScreenOutput["assessment"]; basis: string } {
  const live = matches.filter((m) => m.score >= thresholds.review);
  if (live.length === 0) return { assessment: "clear", basis: "no match reached the review threshold" };
  if (live.some((m) => m.score >= thresholds.hit && !contradicts(m))) {
    return { assessment: "confirmed_hit", basis: "a match at or above the hit threshold is not contradicted by date of birth or country" };
  }
  if (live.every(contradicts)) {
    return { assessment: "name_collision", basis: "every match above the review threshold is contradicted by date of birth or country" };
  }
  return { assessment: "unresolved_review", basis: "a match above the review threshold is neither confirmed nor contradicted" };
}

export const screenPayeeTool = defineTool({
  name: "screen_payee",
  description: "Screen the payee name against the UK and OFAC sanctions lists, using the claimant's date of birth when the payee is the claimant.",
  input: NoInput,
  output: ScreenOutput,
  run(_input, { caseFile: c, deps }): ScreenOutput {
    const request = payeeRequest(c);
    const result = deps.screenName(request);
    const { assessment, basis } = assessMatches(result.matches, result.thresholds);
    return {
      request,
      decision: result.decision,
      topScore: result.topScore,
      thresholds: result.thresholds,
      matches: result.matches.slice(0, 3).map((m) => ({
        entryId: m.entryId,
        list: m.list,
        primaryName: m.primaryName,
        matchedName: m.matchedName,
        score: m.score,
        nameScore: m.reasons.nameScore,
        dobMatch: m.reasons.dobMatch,
        countryMatch: m.reasons.countryMatch,
        programs: m.programs,
      })),
      assessment,
      basis,
    };
  },
  summarise: (o) =>
    o.assessment === "clear"
      ? `payee screening clear (top score ${fmtNum(o.topScore)})`
      : `payee screening ${o.decision}: ${o.assessment.replaceAll("_", " ")} against ${o.matches[0]?.primaryName ?? "an entry"} (score ${fmtNum(o.topScore)})`,
});
