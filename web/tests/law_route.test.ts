import { describe, expect, it } from "vitest";
import { z } from "zod";
import { POST } from "@/app/api/law/route";
import { LawHit } from "@/lib/contracts";

const Reply = z.object({ hits: z.array(LawHit), abstained: z.boolean() });

const CLEAR_QUERY =
  "A person is in breach of this section if he dishonestly makes a false representation and intends to make a gain for himself";

let nextClient = 0;

/** A POST to the handler from a fresh client address, so tests do not share a rate limit window. */
function call(
  body: unknown,
  { contentType = "application/json", client = `10.0.0.${++nextClient}` } = {},
): Promise<Response> {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return POST(
    new Request("http://localhost/api/law", {
      method: "POST",
      headers: { "content-type": contentType, "x-forwarded-for": client },
      body: raw,
    }),
  );
}

describe("POST /api/law", () => {
  it("returns validated hits for a question about the statutes", async () => {
    const response = await call({ query: CLEAR_QUERY, k: 3 });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const reply = Reply.parse(await response.json());
    expect(reply.abstained).toBe(false);
    expect(reply.hits).toHaveLength(3);
    expect(reply.hits[0]?.chunkId).toBe("ukpga-2006-35:s.2");
  });

  it("defaults k to 5 and trims the query", async () => {
    const reply = Reply.parse(await (await call({ query: `  ${CLEAR_QUERY}  ` })).json());
    expect(reply.hits).toHaveLength(5);
  });

  it("answers an out-of-scope question with no hits and the abstained flag", async () => {
    const response = await call({ query: "What is a good recipe for sourdough bread?" });
    expect(response.status).toBe(200);
    expect(Reply.parse(await response.json())).toEqual({ hits: [], abstained: true });
  });

  it.each([
    ["a query shorter than three characters", { query: "ab" }],
    ["a query longer than 300 characters", { query: "x".repeat(301) }],
    ["a blank query", { query: "     " }],
    ["a missing query", { k: 3 }],
    ["k below 1", { query: CLEAR_QUERY, k: 0 }],
    ["k above 8", { query: CLEAR_QUERY, k: 9 }],
    ["a fractional k", { query: CLEAR_QUERY, k: 1.5 }],
    ["a query that is not a string", { query: 12345 }],
  ])("rejects %s with 422", async (_name, body) => {
    const response = await call(body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^invalid fields: /) });
  });

  it("rejects a body that is not JSON with 400 and a wrong content type with 415", async () => {
    expect((await call("{not json")).status).toBe(400);
    expect((await call({ query: CLEAR_QUERY }, { contentType: "text/plain" })).status).toBe(415);
  });

  it("rejects a body over 1 KB with 413", async () => {
    const response = await call({ query: CLEAR_QUERY, padding: "x".repeat(2000) });
    expect(response.status).toBe(413);
  });

  it("allows 30 requests a minute per client and then answers 429 with retry-after", async () => {
    const client = "203.0.113.77";
    for (let i = 0; i < 30; i += 1) {
      expect((await call({ query: CLEAR_QUERY }, { client })).status).toBe(200);
    }
    const blocked = await call({ query: CLEAR_QUERY }, { client });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await call({ query: CLEAR_QUERY }, { client: "203.0.113.78" })).status).toBe(200);
  });
});
