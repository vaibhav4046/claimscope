/**
 * Corrections a reviewer accepted from the review queue, turned into eval cases
 * (scripts/export-feedback.ts writes evals/feedback_cases.json). The gate counts how many the
 * harness now satisfies, and that count may not drop.
 */
import { z } from "zod";
import { Recommendation, type InvestigationReport } from "@/lib/contracts";

export const FeedbackCase = z.discriminatedUnion("kind", [
  /** A finding the reviewer agreed is wrong: it must not be reported again. */
  z.object({ kind: z.literal("finding_wrong"), id: z.string(), caseId: z.string(), statement: z.string(), note: z.string() }),
  /** The outcome the reviewer agreed is right. */
  z.object({ kind: z.literal("recommendation"), id: z.string(), caseId: z.string(), expected: Recommendation, note: z.string() }),
]);
export type FeedbackCase = z.infer<typeof FeedbackCase>;

export const FeedbackCases = z.array(FeedbackCase);

export function satisfies(report: InvestigationReport, expected: FeedbackCase): boolean {
  return expected.kind === "recommendation"
    ? report.recommendation === expected.expected
    : report.findings.every((f) => f.statement !== expected.statement);
}
