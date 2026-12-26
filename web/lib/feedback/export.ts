/**
 * Accepted review-queue items as eval cases. A wrong finding must not be reported again; a
 * reviewer's outcome must be the recommendation. "Right" findings add no case.
 */
import type { Feedback } from "../contracts/feedback";
import type { FeedbackCase } from "../quality/feedback-cases";

export function casesFrom(items: readonly Feedback[]): FeedbackCase[] {
  return items.flatMap((item): FeedbackCase[] => {
    if (item.status !== "accepted") return [];
    if (item.kind === "decision") {
      return [{ kind: "recommendation", id: item.id, caseId: item.caseId, expected: item.outcome, note: item.note }];
    }
    if (item.verdict !== "wrong") return [];
    return [{ kind: "finding_wrong", id: item.id, caseId: item.caseId, statement: item.statement, note: item.note }];
  });
}

/** Existing cases are kept; a case with the same id is replaced by the newer one. */
export function mergeCases(existing: readonly FeedbackCase[], added: readonly FeedbackCase[]): FeedbackCase[] {
  const byId = new Map([...existing, ...added].map((c) => [c.id, c]));
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
