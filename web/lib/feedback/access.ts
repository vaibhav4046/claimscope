/**
 * Who may read and settle the queue. With CLAIMSCOPE_REVIEW_TOKEN set, only a caller that sends it.
 * Without it the queue is closed, unless CLAIMSCOPE_OPEN_REVIEW=1 says this server is private (the
 * local Docker setup, which listens on loopback only).
 */
import { createHash, timingSafeEqual } from "node:crypto";

type Env = Readonly<Record<string, string | undefined>>;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export function mayReview(request: Request, env: Env = process.env): boolean {
  const token = env.CLAIMSCOPE_REVIEW_TOKEN?.trim();
  if (!token) return env.CLAIMSCOPE_OPEN_REVIEW === "1";
  const sent = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  return timingSafeEqual(digest(sent), digest(token));
}
