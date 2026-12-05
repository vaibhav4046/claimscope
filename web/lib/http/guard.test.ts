import { describe, expect, it } from "vitest";
import { z } from "zod";
import { HttpError, createRateLimiter, enforceRateLimit, jsonError, readJson } from "./guard";

const Body = z.object({ name: z.string().min(2) });

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (error instanceof HttpError) return error.status;
    throw error;
  }
}

describe("readJson", () => {
  it("returns validated data", async () => {
    await expect(readJson(post('{"name":"Ada"}'), Body)).resolves.toEqual({ name: "Ada" });
  });

  it("rejects a wrong content type", async () => {
    const request = new Request("http://localhost/api/x", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    expect(await statusOf(readJson(request, Body))).toBe(415);
  });

  it("rejects oversize bodies even without a content-length header", async () => {
    const big = JSON.stringify({ name: "x".repeat(200) });
    expect(await statusOf(readJson(post(big), Body, 64))).toBe(413);
  });

  it("rejects a declared content-length that is over the cap", async () => {
    const big = JSON.stringify({ name: "x".repeat(200) });
    expect(await statusOf(readJson(post(big, { "content-length": "999999" }), Body, 64))).toBe(413);
  });

  it("rejects malformed JSON with 400", async () => {
    expect(await statusOf(readJson(post("{nope"), Body))).toBe(400);
  });

  it("rejects schema violations with 422 and names the field", async () => {
    await expect(readJson(post('{"name":"A"}'), Body)).rejects.toMatchObject({
      status: 422,
      message: "invalid fields: name",
    });
  });
});

describe("rate limiter", () => {
  it("allows the limit, blocks the next call, and resets after the window", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 100).allowed).toBe(true);
    const blocked = limiter.check("a", 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(1);
    expect(limiter.check("b", 200).allowed).toBe(true);
    expect(limiter.check("a", 1000).allowed).toBe(true);
  });

  it("enforceRateLimit throws 429 with retry-after", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const request = new Request("http://localhost/api/x", {
      headers: { "x-forwarded-for": "9.9.9.9, 1.1.1.1" },
    });
    enforceRateLimit(request, limiter);
    expect(() => enforceRateLimit(request, limiter)).toThrowError(
      expect.objectContaining({ status: 429 }),
    );
  });
});

describe("jsonError", () => {
  it("maps HttpError to its status", async () => {
    const response = jsonError(new HttpError(422, "invalid fields: name"));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "invalid fields: name" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("hides the message of unexpected errors", async () => {
    const response = jsonError(new Error("db password is hunter2"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal error" });
  });
});
