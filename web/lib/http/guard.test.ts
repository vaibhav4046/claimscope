import { describe, expect, it } from "vitest";
import { z } from "zod";
import { HttpError, clientKey, createRateLimiter, enforceRateLimit, jsonError, readJson } from "./guard";

const Body = z.object({ name: z.string().min(2) });

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

/** A POST whose body is a stream, so the request carries no content-length. */
function chunkedPost(body: ReadableStream<Uint8Array>): Request {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    duplex: "half",
  };
  return new Request("http://localhost/api/x", init);
}

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  const queue = [...chunks];
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = queue.shift();
      if (next) controller.enqueue(next);
      else controller.close();
    },
  });
}

/** A lazily produced body of `count` chunks that records how many were pulled and whether it was cancelled. */
function chunkedBody(count: number, chunkBytes: number) {
  let pulled = 0;
  let cancelled = false;
  const chunk = new Uint8Array(chunkBytes).fill(0x78);
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      if (pulled > count) controller.close();
      else controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  return { body, pulled: () => pulled, cancelled: () => cancelled };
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

  it("stops reading a chunked oversize body as soon as the cap is crossed", async () => {
    const stream = chunkedBody(40_000, 1024);
    const request = chunkedPost(stream.body);
    expect(await statusOf(readJson(request, Body, 8 * 1024))).toBe(413);
    expect(stream.pulled()).toBeLessThan(20);
    expect(stream.cancelled()).toBe(true);
  });

  it("rejects a body larger than an understated content-length", async () => {
    const big = JSON.stringify({ name: "x".repeat(200) });
    expect(await statusOf(readJson(post(big, { "content-length": "5" }), Body, 64))).toBe(413);
  });

  it("accepts a chunked body under the cap and decodes a character split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"name":"Zoë"}');
    const cut = bytes.indexOf(0xc3) + 1;
    const request = chunkedPost(streamOf([bytes.slice(0, cut), bytes.slice(cut)]));
    await expect(readJson(request, Body, 64)).resolves.toEqual({ name: "Zoë" });
  });

  it("treats a request with no body as empty JSON, which is a 400 not a crash", async () => {
    const request = new Request("http://localhost/api/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(await statusOf(readJson(request, Body))).toBe(400);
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

describe("clientKey", () => {
  const keyFor = (header: string | null): string =>
    clientKey(new Request("http://localhost/api/x", header === null ? {} : { headers: { "x-forwarded-for": header } }));

  it("counts from the end behind a trusted proxy, where the client cannot write", () => {
    const request = new Request("http://localhost/api/x", { headers: { "x-forwarded-for": "9.9.9.9, 1.1.1.1" } });
    expect(clientKey(request, 1)).toBe("1.1.1.1");
    expect(clientKey(request, 2)).toBe("9.9.9.9");
    expect(clientKey(request, 3)).toBe("unknown");
    expect(clientKey(request, Number.NaN)).toBe("9.9.9.9");
  });

  it("uses the first hop", () => {
    expect(keyFor("9.9.9.9, 1.1.1.1")).toBe("9.9.9.9");
  });

  it("limits a whole IPv6 /64 as one client", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const from = (address: string): Request =>
      new Request("http://localhost/api/x", { headers: { "x-forwarded-for": address } });
    enforceRateLimit(from("2001:db8:5:6:1::1"), limiter);
    expect(() => enforceRateLimit(from("2001:db8:5:6:2::2"), limiter)).toThrowError(
      expect.objectContaining({ status: 429 }),
    );
    expect(() => enforceRateLimit(from("2001:db8:5:7::1"), limiter)).not.toThrow();
  });

  it("falls back to the shared bucket without a header", () => {
    expect(keyFor(null)).toBe("unknown");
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
