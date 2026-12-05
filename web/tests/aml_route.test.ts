import { describe, expect, it } from "vitest";
import * as route from "@/app/api/screen/route";
import { loadSanctions } from "@/lib/aml";
import { ScreenResult } from "@/lib/contracts";

let nextClient = 0;

/** Each test uses its own client address so the module-level rate limiter never couples them. */
function post(body: string, headers: Record<string, string> = {}): Request {
  nextClient += 1;
  return new Request("http://localhost/api/screen", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `203.0.113.${nextClient}`,
      ...headers,
    },
    body,
  });
}

function listedEntry() {
  const entry = loadSanctions().entries.find((e) => e.type === "person" && e.names.length > 2);
  if (!entry) throw new Error("index has no person entry with aliases");
  return entry;
}

describe("POST /api/screen", () => {
  it("exports only POST", () => {
    expect(Object.keys(route)).toEqual(["POST"]);
  });

  it("returns a contract-valid hit for a listed name", async () => {
    const entry = listedEntry();
    const response = await route.POST(post(JSON.stringify({ name: entry.primaryName })));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = ScreenResult.parse(await response.json());
    expect(result.decision).toBe("hit");
    expect(result.matches.length).toBeLessThanOrEqual(10);
    expect(result.matches.map((m) => m.entryId)).toContain(entry.id);
    expect(result.topScore).toBe(result.matches[0]?.score);
  });

  it("returns clear for a name that resembles nothing on the lists", async () => {
    const response = await route.POST(post(JSON.stringify({ name: "Qxzvwk Jfhpqz" })));
    expect(response.status).toBe(200);
    const result = ScreenResult.parse(await response.json());
    expect(result.decision).toBe("clear");
  });

  it("uses date of birth and country to lower a mismatching candidate", async () => {
    const entry = listedEntry();
    const bare = ScreenResult.parse(
      await (await route.POST(post(JSON.stringify({ name: entry.primaryName })))).json(),
    );
    const mismatch = ScreenResult.parse(
      await (
        await route.POST(post(JSON.stringify({ name: entry.primaryName, dobYear: 2099, country: "NZ" })))
      ).json(),
    );
    const before = bare.matches.find((m) => m.entryId === entry.id);
    const after = mismatch.matches.find((m) => m.entryId === entry.id);
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after?.score).toBeLessThan(before?.score ?? 0);
    expect(after?.reasons.dobMatch).toBe(false);
  });

  it("rejects a name that is too short with 422 naming the field", async () => {
    const response = await route.POST(post(JSON.stringify({ name: "A" })));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "invalid fields: name" });
  });

  it("rejects a malformed body with 400", async () => {
    const response = await route.POST(post("{not json"));
    expect(response.status).toBe(400);
  });

  it("rejects an oversize body with 413", async () => {
    const response = await route.POST(post(JSON.stringify({ name: "A".repeat(3000) })));
    expect(response.status).toBe(413);
  });

  it("rejects a wrong content type with 415", async () => {
    const response = await route.POST(post('{"name":"Ada Lovelace"}', { "content-type": "text/plain" }));
    expect(response.status).toBe(415);
  });

  it("rate limits one client at 30 requests a minute and leaves others alone", async () => {
    const body = JSON.stringify({ name: "Ada Lovelace" });
    const headers = { "x-forwarded-for": "198.51.100.77" };
    for (let i = 0; i < 30; i += 1) {
      expect((await route.POST(post(body, headers))).status).toBe(200);
    }
    const limited = await route.POST(post(body, headers));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await route.POST(post(body))).status).toBe(200);
  });
});
