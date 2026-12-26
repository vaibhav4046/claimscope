/** Sends one item to the review queue from the browser. It never throws: the caller shows the outcome. */
import type { FeedbackSubmission } from "@/lib/contracts/feedback";

export type SendResult = { ok: true; id: string } | { ok: false; reason: string };

export async function sendFeedback(submission: FeedbackSubmission): Promise<SendResult> {
  try {
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(submission),
    });
    const body = (await response.json()) as { id?: string; error?: string };
    if (response.ok && body.id) return { ok: true, id: body.id };
    return { ok: false, reason: body.error ?? `the server answered ${response.status}` };
  } catch {
    return { ok: false, reason: "the server could not be reached" };
  }
}
