/**
 * What an investigator sends back about a report, and how a reviewer settles it. All text here is
 * written by a user: show it as data, never run it or hand it to a model as instructions.
 */
import { z } from "zod";
import { IsoDateTime, Recommendation } from "./common";
import { Planner } from "./harness";

const CaseId = z.string().regex(/^CLM-\d{6}$/);
const NOTE_MAX = 500;

export const FindingFeedback = z.object({
  kind: z.literal("finding"),
  caseId: CaseId,
  planner: Planner,
  verdict: z.enum(["right", "wrong"]),
  statement: z.string().trim().min(1).max(600),
  evidenceIds: z.array(z.string().regex(/^E\d{1,3}$/)).max(10),
  note: z.string().trim().max(NOTE_MAX).default(""),
});

export const DecisionFeedback = z.object({
  kind: z.literal("decision"),
  caseId: CaseId,
  planner: Planner,
  recommended: Recommendation,
  outcome: Recommendation,
  note: z.string().trim().max(NOTE_MAX).default(""),
});

export const FeedbackSubmission = z.discriminatedUnion("kind", [FindingFeedback, DecisionFeedback]);
export type FeedbackSubmission = z.infer<typeof FeedbackSubmission>;

export const ReviewStatus = z.enum(["pending", "accepted", "rejected"]);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

const Settled = z.object({
  id: z.string().regex(/^FB-[0-9a-f]{12}$/),
  createdAt: IsoDateTime,
  status: ReviewStatus,
  reviewedAt: IsoDateTime.nullable(),
  reviewNote: z.string().max(NOTE_MAX),
});

export const Feedback = z.discriminatedUnion("kind", [
  FindingFeedback.extend(Settled.shape),
  DecisionFeedback.extend(Settled.shape),
]);
export type Feedback = z.infer<typeof Feedback>;

export const FeedbackDecision = z.object({
  id: z.string().regex(/^FB-[0-9a-f]{12}$/),
  status: z.enum(["accepted", "rejected"]),
  note: z.string().trim().max(NOTE_MAX).default(""),
});
export type FeedbackDecision = z.infer<typeof FeedbackDecision>;
