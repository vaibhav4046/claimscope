/**
 * Turns the evidence ledger into an assessment: which signal families are strong, what the
 * sanctions screening amounts to, and what only justifies asking for more information.
 *
 * The planner, the report builder and the verifier all call assess(), so a report is judged by the
 * same rules that produced it. Evidence is re-parsed with each tool's output schema, so a forged or
 * malformed evidence entry is ignored rather than trusted.
 *
 * Signal families (a referral needs two different ones). They are different tools reading
 * different evidence, but they are partly correlated, not independent: the model's feature vector
 * already carries shared-contact counts (network), the collision lookup (external_record), injured
 * count per occupant (plausibility) and narrative similarity (precedent), and the rule scenarios
 * read the same structured data as the model. Two families agreeing is weaker corroboration than
 * two independent sources would be.
 *   claim_features   model band high or critical, or three strong rule scenarios (one family:
 *                    the scenarios and the model read the same structured claim data)
 *   network          a ring with at least one strong link and enough aggregate member risk
 *   external_record  an injury claim asserting police attendance with no STATS19 collision
 *   plausibility     injured count impossible or implausible against occupants and STATS19
 *   precedent        near-duplicate narratives that were labelled fraud in the train split. The
 *                    one family derived from claim text: similar_claims tokenises the narrative
 *                    (after the injection guard) and compares it with labelled train narratives
 */
import type { z } from "zod";
import type { Evidence, ToolName } from "../contracts";
import {
  MIN_FRAUD_NEAR_DUPLICATES,
  PRECEDENT_FRAUD_SHARE_MIN,
  RING_SCORE_MIN,
  STRONG_SCENARIO_COUNT,
} from "./constants";
import { GetCaseOutput } from "./tools/case";
import { CollisionOutput, PlausibilityOutput } from "./tools/checks";
import { SearchLawOutput, SimilarOutput } from "./tools/knowledge";
import { RingOutput, ScreenOutput } from "./tools/network";
import { ScenariosOutput, ScoreOutput } from "./tools/scoring";

export type FamilyId = "claim_features" | "network" | "external_record" | "plausibility" | "precedent";

export interface Held<T> {
  readonly id: string;
  readonly out: T;
}

export interface FamilyVerdict {
  readonly family: FamilyId;
  readonly strong: boolean;
  readonly evidenceIds: readonly string[];
}

export type SanctionsStatus = "not_screened" | ScreenOutput["assessment"];

export interface Assessment {
  readonly caseView?: Held<GetCaseOutput>;
  readonly score?: Held<ScoreOutput>;
  readonly scenarios?: Held<ScenariosOutput>;
  readonly ring?: Held<RingOutput>;
  readonly collision?: Held<CollisionOutput>;
  readonly plausibility?: Held<PlausibilityOutput>;
  readonly screen?: Held<ScreenOutput>;
  readonly similar?: Held<SimilarOutput>;
  readonly law?: Held<SearchLawOutput>;
  readonly families: readonly FamilyVerdict[];
  readonly strongFamilies: readonly FamilyId[];
  readonly sanctions: SanctionsStatus;
  /** Reasons to ask for information that do not amount to a strong signal. */
  readonly weakReasons: readonly string[];
}

function latest<T>(
  evidence: readonly Evidence[],
  tool: ToolName,
  schema: z.ZodType<T>,
  keep: (out: T) => boolean = () => true,
): Held<T> | undefined {
  for (let i = evidence.length - 1; i >= 0; i--) {
    const entry = evidence[i];
    if (entry.tool !== tool) continue;
    const parsed = schema.safeParse(entry.data);
    if (parsed.success && keep(parsed.data)) return { id: entry.id, out: parsed.data };
  }
  return undefined;
}

/** A ring counts as a network signal only with a strong link, no weak-only flag and enough member risk. */
export function ringIsStrong(ring: RingOutput): boolean {
  return ring.inRing && !ring.weakLinksOnly && ring.strongLinkCount >= 1 && ring.score >= RING_SCORE_MIN;
}

function precedentIsStrong(similar: SimilarOutput): boolean {
  const { nearDuplicates, fraudNearDuplicates } = similar;
  return (
    nearDuplicates > 0 &&
    fraudNearDuplicates >= MIN_FRAUD_NEAR_DUPLICATES &&
    fraudNearDuplicates / nearDuplicates >= PRECEDENT_FRAUD_SHARE_MIN
  );
}

type Parts = Omit<Assessment, "families" | "strongFamilies" | "sanctions" | "weakReasons">;

function featuresVerdict({ score, scenarios }: Parts): FamilyVerdict | undefined {
  if (score === undefined && scenarios === undefined) return undefined;
  const bandStrong = score !== undefined && (score.out.band === "high" || score.out.band === "critical");
  const rulesStrong = scenarios !== undefined && scenarios.out.strongCount >= STRONG_SCENARIO_COUNT;
  const ids = [score?.id, scenarios?.id].filter((id): id is string => id !== undefined);
  return { family: "claim_features", strong: bandStrong || rulesStrong, evidenceIds: ids };
}

function familyVerdicts(parts: Parts): FamilyVerdict[] {
  const verdicts: Array<FamilyVerdict | undefined> = [
    featuresVerdict(parts),
    parts.ring?.out.inRing
      ? { family: "network", strong: ringIsStrong(parts.ring.out), evidenceIds: [parts.ring.id] }
      : undefined,
    parts.collision?.out.applicable
      ? { family: "external_record", strong: parts.collision.out.conclusion === "not_found", evidenceIds: [parts.collision.id] }
      : undefined,
    parts.plausibility && parts.plausibility.out.verdict !== "not_applicable"
      ? {
          family: "plausibility",
          strong: parts.plausibility.out.verdict === "impossible" || parts.plausibility.out.verdict === "implausible",
          evidenceIds: [parts.plausibility.id],
        }
      : undefined,
    parts.similar && parts.similar.out.returned > 0
      ? { family: "precedent", strong: precedentIsStrong(parts.similar.out), evidenceIds: [parts.similar.id] }
      : undefined,
  ];
  return verdicts.filter((v): v is FamilyVerdict => v !== undefined);
}

function weakReasonsFor(parts: Parts, features: FamilyVerdict | undefined): string[] {
  const reasons: string[] = [];
  if (parts.score?.out.band === "medium" && features?.strong !== true) reasons.push("the model band is medium");
  if (parts.screen?.out.assessment === "unresolved_review") reasons.push("the payee name match needs identity confirmation");
  return reasons;
}

/** Read the ledger. Only the latest successful evidence per tool counts; what-if scores never do. */
export function assess(evidence: readonly Evidence[]): Assessment {
  const parts: Parts = {
    caseView: latest(evidence, "get_case", GetCaseOutput),
    score: latest(evidence, "score_claim", ScoreOutput, (o) => !o.whatIf),
    scenarios: latest(evidence, "run_scenarios", ScenariosOutput),
    ring: latest(evidence, "ring_report", RingOutput),
    collision: latest(evidence, "verify_collision", CollisionOutput),
    plausibility: latest(evidence, "plausibility", PlausibilityOutput),
    screen: latest(evidence, "screen_payee", ScreenOutput),
    similar: latest(evidence, "similar_claims", SimilarOutput),
    law: latest(evidence, "search_law", SearchLawOutput),
  };
  const families = familyVerdicts(parts);
  return {
    ...parts,
    families,
    strongFamilies: families.filter((f) => f.strong).map((f) => f.family),
    sanctions: parts.screen?.out.assessment ?? "not_screened",
    weakReasons: weakReasonsFor(parts, families.find((f) => f.family === "claim_features")),
  };
}
