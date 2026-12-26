/**
 * The review queue: an append-only JSON-lines log of submissions and verdicts, folded on read.
 * ponytail: one file on one instance's disk, read in full per request. Move to Postgres when there
 * is more than one instance or the file passes a few thousand lines.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { z } from "zod";
import { Feedback, FeedbackDecision, type FeedbackSubmission } from "../contracts/feedback";
import { IsoDateTime } from "../contracts/common";
import { log } from "../obs/log";

/** Submissions need no token, so both the open backlog and the file on disk are bounded. */
export const MAX_PENDING = 1000;
export const MAX_BYTES = 5 * 1024 * 1024;

const Line = z.discriminatedUnion("type", [
  z.object({ type: z.literal("submitted"), item: Feedback }),
  z.object({ type: z.literal("decided"), decision: FeedbackDecision, at: IsoDateTime }),
]);

export interface FeedbackStore {
  list(): Feedback[];
  /** Null when the queue is full. */
  submit(submission: FeedbackSubmission): Feedback | null;
  /** Undefined when there is no such item. A verdict may be changed; the last one stands. */
  decide(decision: FeedbackDecision): Feedback | undefined;
}

export function fileStore(dir: string, now: () => Date = () => new Date()): FeedbackStore {
  const path = join(dir, "feedback.jsonl");

  function read(): Map<string, Feedback> {
    let text = "";
    try {
      text = readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const items = new Map<string, Feedback>();
    for (const [index, raw] of text.split("\n").entries()) {
      if (raw.trim() === "") continue;
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        json = null;
      }
      const line = Line.safeParse(json);
      if (!line.success) {
        log("warn", "feedback line skipped", { line: index + 1 });
      } else if (line.data.type === "submitted") {
        items.set(line.data.item.id, line.data.item);
      } else {
        const { decision, at } = line.data;
        const item = items.get(decision.id);
        if (item) items.set(item.id, { ...item, status: decision.status, reviewNote: decision.note, reviewedAt: at });
      }
    }
    return items;
  }

  function append(line: z.infer<typeof Line>): void {
    mkdirSync(dir, { recursive: true });
    appendFileSync(path, `${JSON.stringify(line)}\n`, "utf8");
  }

  function full(): boolean {
    let bytes = 0;
    try {
      bytes = statSync(path).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return bytes >= MAX_BYTES || [...read().values()].filter((item) => item.status === "pending").length >= MAX_PENDING;
  }

  return {
    list: () => [...read().values()],
    submit(submission) {
      if (full()) return null;
      const item: Feedback = {
        ...submission,
        id: `FB-${randomBytes(6).toString("hex")}`,
        createdAt: now().toISOString(),
        status: "pending",
        reviewedAt: null,
        reviewNote: "",
      };
      append({ type: "submitted", item });
      return item;
    },
    decide(decision) {
      if (!read().has(decision.id)) return undefined;
      append({ type: "decided", decision, at: now().toISOString() });
      return read().get(decision.id);
    },
  };
}

type Env = Readonly<Record<string, string | undefined>>;

/** The configured queue directory, or null when this server keeps no queue (a read-only host). */
export function feedbackDir(env: Env = process.env): string | null {
  const configured = env.CLAIMSCOPE_FEEDBACK_DIR?.trim();
  if (configured) return resolve(configured);
  return env.NODE_ENV === "development" ? join(process.cwd(), "..", ".work", "feedback") : null;
}
