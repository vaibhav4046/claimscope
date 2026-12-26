import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mayReview } from "../lib/feedback/access";
import { casesFrom, mergeCases } from "../lib/feedback/export";
import { decideFeedback, listFeedback, submitFeedback, type FeedbackOptions } from "../lib/feedback/handlers";
import { feedbackDir, fileStore } from "../lib/feedback/store";
import { createRateLimiter } from "../lib/http/guard";

const wrongFinding = {
  kind: "finding",
  caseId: "CLM-000001",
  planner: "playbook",
  verdict: "wrong",
  statement: "The claim is in a ring of 4 claims.",
  evidenceIds: ["E5"],
  note: "Same household, not a ring.",
};

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "claimscope-feedback-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const options = (over: Partial<FeedbackOptions> = {}): FeedbackOptions => ({
  store: () => fileStore(dir),
  caseExists: (id) => id === "CLM-000001",
  limiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
  mayReview: () => true,
  ...over,
});

const post = (body: unknown, path = "/api/feedback"): Request =>
  new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("the review queue", () => {
  it("queues a correction, settles it, and turns the accepted one into an eval case", async () => {
    const created = await submitFeedback(post(wrongFinding), options());
    expect(created.status).toBe(201);
    const { id, status } = await created.json();
    expect(status).toBe("pending");

    const decided = await decideFeedback(post({ id, status: "accepted" }, "/api/feedback/decide"), options());
    expect((await decided.json()).status).toBe("accepted");

    const items = fileStore(dir).list();
    expect(casesFrom(items)).toEqual([
      { kind: "finding_wrong", id, caseId: "CLM-000001", statement: wrongFinding.statement, note: wrongFinding.note },
    ]);
    expect(mergeCases(casesFrom(items), casesFrom(items))).toHaveLength(1);
    const listed = await listFeedback(new Request("http://localhost/api/feedback"), options()).json();
    expect(listed.items).toHaveLength(1);
  });

  it("refuses an unknown case, a bad body and a server with no queue", async () => {
    expect((await submitFeedback(post({ ...wrongFinding, caseId: "CLM-999999" }), options())).status).toBe(404);
    expect((await submitFeedback(post({ ...wrongFinding, statement: "" }), options())).status).toBe(422);
    expect((await submitFeedback(post(wrongFinding), options({ store: () => null }))).status).toBe(503);
  });

  it("keeps the queue closed to a caller who may not review", async () => {
    const closed = options({ mayReview: () => false });
    expect(listFeedback(new Request("http://localhost/api/feedback"), closed).status).toBe(401);
    expect((await decideFeedback(post({ id: "FB-000000000000", status: "accepted" }), closed)).status).toBe(401);
  });

  it("skips a damaged line and keeps the rest", () => {
    const store = fileStore(dir);
    store.submit({ ...wrongFinding, kind: "finding", planner: "playbook", verdict: "wrong" });
    appendFileSync(join(dir, "feedback.jsonl"), "{half a line\n");
    expect(store.list()).toHaveLength(1);
  });
});

describe("review access", () => {
  const request = (token?: string): Request =>
    new Request("http://localhost/api/feedback", { headers: token ? { authorization: `Bearer ${token}` } : {} });

  it("needs the token when one is set, and is closed by default without one", () => {
    const env = { CLAIMSCOPE_REVIEW_TOKEN: "t-1" };
    expect(mayReview(request("t-1"), env)).toBe(true);
    expect(mayReview(request("t-2"), env)).toBe(false);
    expect(mayReview(request(), env)).toBe(false);
    expect(mayReview(request(), {})).toBe(false);
    expect(mayReview(request(), { CLAIMSCOPE_OPEN_REVIEW: "1" })).toBe(true);
  });

  it("keeps no queue in production unless a directory is named", () => {
    expect(feedbackDir({ NODE_ENV: "production" })).toBeNull();
    expect(feedbackDir({ NODE_ENV: "production", CLAIMSCOPE_FEEDBACK_DIR: "queue" })).toContain("queue");
  });
});
