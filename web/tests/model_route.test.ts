import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as route from "@/app/api/score/route";
import type { CaseFile } from "@/lib/contracts";
import { clearDataCache, getCase, getCases } from "@/lib/data";
import { loadModel } from "@/lib/model";
import { MAX_OVERRIDES, ScoreResponse } from "@/lib/model/api";
import { tinyBundle } from "@/tests/fixtures/model-bundles";

/**
 * Drives POST /api/score with real Request objects against the fixture data directory
 * (web/tests/fixtures/data: 182 simulated cases and a 20-feature, 12-tree model).
 */
const FIXTURE_DIR = join(process.cwd(), "tests", "fixtures", "data");
const POST = route.POST;

let nextClient = 0;
const previousDataDir = process.env.CLAIMSCOPE_DATA_DIR;

function useDataDir(dir: string): void {
  process.env.CLAIMSCOPE_DATA_DIR = dir;
  clearDataCache();
}

beforeAll(() => useDataDir(FIXTURE_DIR));

afterAll(() => {
  if (previousDataDir === undefined) delete process.env.CLAIMSCOPE_DATA_DIR;
  else process.env.CLAIMSCOPE_DATA_DIR = previousDataDir;
  clearDataCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A POST from a fresh client address, so tests do not share a rate limit window. */
function call(
  body: unknown,
  { contentType = "application/json", client = `10.1.0.${++nextClient}` } = {},
): Promise<Response> {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  return POST(
    new Request("http://localhost/api/score", {
      method: "POST",
      headers: { "content-type": contentType, "x-forwarded-for": client },
      body: raw,
    }),
  );
}

/** A fixture case whose amount ratio is below the first cut point of the first tree (1.35). */
function lowAmountCase(): CaseFile {
  const found = getCases().find((c) => c.features.amount_ratio < 1.35);
  if (found === undefined) throw new Error("no fixture case with a low amount_ratio");
  return found;
}

async function parsed(response: Response): Promise<ScoreResponse> {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return ScoreResponse.parse(await response.json());
}

describe("POST /api/score", () => {
  it("exports only POST, because a segment config export breaks the Next 16 build", () => {
    expect(Object.keys(route)).toEqual(["POST"]);
  });

  it("scores the stored features as the baseline and sends no what-if without overrides", async () => {
    const claim = lowAmountCase();
    const reply = await parsed(await call({ caseId: claim.id }));
    expect(reply.caseId).toBe(claim.id);
    expect(reply.whatIf).toBeNull();
    expect(reply.overridden).toEqual([]);
    expect(reply.modelVersion).toBe(loadModel().version);
    expect(reply.baseline).toEqual(loadModel().score(claim.features));
    expect(reply.baseline.raw).toBeCloseTo(claim.risk.raw, 9);
    expect(reply.baseline.band).toBe(claim.risk.band);
  });

  it("treats an empty overrides object like no overrides", async () => {
    const reply = await parsed(await call({ caseId: lowAmountCase().id, overrides: {} }));
    expect(reply.whatIf).toBeNull();
    expect(reply.overridden).toEqual([]);
  });

  it("scores a what-if on a copy and reports the overridden names in request order", async () => {
    const claim = lowAmountCase();
    const before = { ...claim.features };
    const overrides = { missing_fields: 0, amount_ratio: 10 };
    const reply = await parsed(await call({ caseId: claim.id, overrides }));
    expect(reply.overridden).toEqual(["missing_fields", "amount_ratio"]);
    expect(reply.baseline).toEqual(loadModel().score(claim.features));
    expect(reply.whatIf).toEqual(loadModel().score({ ...claim.features, ...overrides }));
    expect(reply.whatIf?.raw).not.toBe(reply.baseline.raw);
    expect(getCase(claim.id)?.features).toEqual(before);
  });

  it("returns an identical what-if when an override repeats the stored value", async () => {
    const claim = lowAmountCase();
    const reply = await parsed(
      await call({ caseId: claim.id, overrides: { amount_ratio: claim.features.amount_ratio } }),
    );
    expect(reply.overridden).toEqual(["amount_ratio"]);
    expect(reply.whatIf).toEqual(reply.baseline);
  });

  it("answers 404 for a well-formed id that is not in the book", async () => {
    const response = await call({ caseId: "CLM-999999" });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "case not found" });
  });

  it("answers 422 naming each override that is not a model feature", async () => {
    const claim = lowAmountCase();
    const one = await call({ caseId: claim.id, overrides: { amount_ratioo: 1 } });
    expect(one.status).toBe(422);
    expect(await one.json()).toEqual({ error: "unknown feature: amount_ratioo" });
    const two = await call({ caseId: claim.id, overrides: { amount_ratio: 1, nope: 1, zilch: 2 } });
    expect(two.status).toBe(422);
    expect(await two.json()).toEqual({ error: "unknown feature: nope, zilch" });
  });

  it("does not let a __proto__ or inherited name through as a feature", async () => {
    const claim = lowAmountCase();
    const hostile = `{"caseId":"${claim.id}","overrides":{"__proto__":1}}`;
    expect((await call(hostile)).status).toBe(422);
    const inherited = await call({ caseId: claim.id, overrides: { constructor: 1 } });
    expect(inherited.status).toBe(422);
  });

  it.each([
    ["a missing caseId", {}],
    ["a caseId that is not a string", { caseId: 123456 }],
    ["a lower-case caseId", { caseId: "clm-000001" }],
    ["a caseId with five digits", { caseId: "CLM-00001" }],
    ["a caseId with seven digits", { caseId: "CLM-0000001" }],
    ["a caseId with a trailing newline", { caseId: "CLM-000001\n" }],
    ["overrides that are not an object", { caseId: "CLM-000001", overrides: [1, 2] }],
    ["an override value that is a string", { caseId: "CLM-000001", overrides: { amount_ratio: "2" } }],
    ["an override value that is null", { caseId: "CLM-000001", overrides: { amount_ratio: null } }],
    ["an override name over 64 characters", { caseId: "CLM-000001", overrides: { ["x".repeat(65)]: 1 } }],
    [
      `${MAX_OVERRIDES + 1} overrides`,
      { caseId: "CLM-000001", overrides: Object.fromEntries(Array.from({ length: MAX_OVERRIDES + 1 }, (_, i) => [`f${i}`, 1])) },
    ],
  ])("answers 422 for %s", async (_name, body) => {
    const response = await call(body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^invalid fields: /) });
  });

  it("accepts exactly 45 overrides at the schema and then checks their names", async () => {
    const overrides = Object.fromEntries(Array.from({ length: MAX_OVERRIDES }, (_, i) => [`f${i}`, 1]));
    const response = await call({ caseId: "CLM-000001", overrides });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^unknown feature: f0, f1,/) });
  });

  it("rejects an override too large for a double, which JSON.parse turns into Infinity", async () => {
    const response = await call(`{"caseId":"CLM-000001","overrides":{"amount_ratio":1e999}}`);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^invalid fields: overrides/) });
  });

  it("rejects a body that is not JSON with 400 and a wrong content type with 415", async () => {
    expect((await call("{not json")).status).toBe(400);
    expect((await call({ caseId: "CLM-000001" }, { contentType: "text/plain" })).status).toBe(415);
  });

  it("rejects a body over 4 KB with 413", async () => {
    const response = await call({ caseId: "CLM-000001", padding: "x".repeat(5000) });
    expect(response.status).toBe(413);
  });

  it("allows 60 requests a minute per client and then answers 429 with retry-after", async () => {
    const client = "203.0.113.90";
    for (let i = 0; i < 60; i += 1) {
      expect((await call({ caseId: "CLM-000001" }, { client })).status).toBe(200);
    }
    const blocked = await call({ caseId: "CLM-000001" }, { client });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await call({ caseId: "CLM-000001" }, { client: "203.0.113.91" })).status).toBe(200);
  });
});

describe("POST /api/score when the server side is broken", () => {
  let scratch = "";

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "claimscope-score-"));
  });

  afterAll(() => {
    useDataDir(FIXTURE_DIR);
    rmSync(scratch, { recursive: true, force: true });
  });

  /** Answers 500 with a fixed body, logs the real error, and shows nothing of it to the caller. */
  async function expectGenericFailure(): Promise<void> {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await call({ caseId: "CLM-000001" });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal error"}');
    expect(log).toHaveBeenCalledOnce();
  }

  it("hides the path of a data directory that has no artifacts", async () => {
    useDataDir(join(scratch, "nothing-here"));
    await expectGenericFailure();
  });

  it("hides the details of a case book that does not match the model", async () => {
    const dir = join(scratch, "mismatch");
    useDataDir(dir);
    mkdirSync(dir);
    copyFileSync(join(FIXTURE_DIR, "cases.json"), join(dir, "cases.json"));
    writeFileSync(join(dir, "model.json"), JSON.stringify(tinyBundle()));
    await expectGenericFailure();
  });
});
