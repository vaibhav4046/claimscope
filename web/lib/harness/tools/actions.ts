/**
 * draft_referral and request_human_review: the two outward actions. Neither pays, declines or
 * contacts anyone. A draft is composed purely from evidence already gathered, and a review request
 * only queues the case for a person.
 */
import { z } from "zod";
import { Finding } from "../../contracts";
import { MIN_STRONG_FAMILIES_FOR_REFERRAL } from "../constants";
import { checkAction } from "../policy";
import { assess, type FamilyId } from "../signals";
import { familyFindings, screeningFindings } from "../statements";
import { defineTool, NoInput } from "./types";

const CHECKS: Record<FamilyId, string> = {
  claim_features: "Review the claim file with the handler, starting from the model's top drivers.",
  network: "Compare the contact, bank and vehicle details shared across the linked claims.",
  external_record: "Ask for the police reference and confirm the incident with the force.",
  plausibility: "Obtain statements and medical evidence for each injured occupant.",
  precedent: "Compare the narrative with the linked precedent claims for shared wording.",
};

export const ReferralOutput = z.object({
  caseId: z.string(),
  status: z.literal("draft"),
  /** True when the evidence gathered so far satisfies the referral policy. */
  ready: z.boolean(),
  priority: z.enum(["routine", "urgent"]),
  grounds: z.array(Finding),
  entities: z.object({
    claimantName: z.string(),
    payeeName: z.string(),
    ringId: z.string().nullable(),
    repairer: z.string().nullable(),
    solicitor: z.string().nullable(),
  }),
  amountClaimed: z.number(),
  suggestedChecks: z.array(z.string()),
  lawChunkIds: z.array(z.string()),
});
export type ReferralOutput = z.infer<typeof ReferralOutput>;

export const draftReferralTool = defineTool({
  name: "draft_referral",
  description: "Compose a draft SIU referral from the evidence gathered so far. It sends nothing.",
  input: NoInput,
  output: ReferralOutput,
  run(_input, { caseFile: c, evidence }): ReferralOutput {
    const a = assess(evidence);
    const grounds = [
      ...a.strongFamilies.flatMap((family) => familyFindings(a, family)).filter((f) => f.severity !== "info"),
      ...(a.sanctions === "confirmed_hit" ? screeningFindings(a) : []),
    ];
    return {
      caseId: c.id,
      status: "draft",
      ready: checkAction("refer_siu", a).ok,
      priority: a.strongFamilies.length > MIN_STRONG_FAMILIES_FOR_REFERRAL ? "urgent" : "routine",
      grounds,
      entities: {
        claimantName: c.claimant.name,
        payeeName: c.payeeName,
        ringId: c.ringId,
        repairer: c.repairer?.name ?? null,
        solicitor: c.solicitor?.name ?? null,
      },
      amountClaimed: c.amountClaimed,
      suggestedChecks: a.strongFamilies.map((family) => CHECKS[family]),
      lawChunkIds: a.law?.out.hits.map((h) => h.chunkId) ?? [],
    };
  },
  summarise: (o) =>
    o.ready
      ? `draft referral ready with ${o.grounds.length} ground(s), priority ${o.priority}`
      : "draft referral is not ready: the evidence does not yet satisfy the referral policy",
});

export const REVIEW_REASONS = ["sanctions_hit", "single_strong_signal", "conflicting_evidence", "insufficient_evidence"] as const;

export const ReviewInput = z.object({ reason: z.enum(REVIEW_REASONS) });

export const ReviewOutput = z.object({
  requested: z.literal(true),
  caseId: z.string(),
  queue: z.literal("human_review"),
  reason: z.enum(REVIEW_REASONS),
  evidenceCount: z.number().int(),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;

export const requestHumanReviewTool = defineTool({
  name: "request_human_review",
  description: "Queue the case for a person to review. Use when a sanctions hit is confirmed or the evidence is not enough.",
  input: ReviewInput,
  output: ReviewOutput,
  run: ({ reason }, { caseFile, evidence }): ReviewOutput => ({
    requested: true,
    caseId: caseFile.id,
    queue: "human_review",
    reason,
    evidenceCount: evidence.length,
  }),
  summarise: (o) => `queued for human review (${o.reason.replaceAll("_", " ")})`,
});
