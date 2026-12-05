import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clearDataCache } from "../lib/data";
import { DepsUnavailableError } from "../lib/harness/deps";
import { investigate } from "../lib/harness/run";
import { getRuntime } from "../lib/harness/runtime";
import { loadRealDeps } from "../lib/harness/real-deps";
import { verifyReport } from "../lib/harness/verify";
import { FIXTURE_DIR, findCase, loadFixtures } from "./fixtures/harness-support";

const fixtures = loadFixtures();

beforeAll(() => {
  vi.stubEnv("CLAIMSCOPE_DATA_DIR", FIXTURE_DIR);
  for (const key of ["AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN", "ANTHROPIC_API_KEY"]) vi.stubEnv(key, "");
  clearDataCache();
});

afterAll(() => {
  vi.unstubAllEnvs();
  clearDataCache();
});

describe("the real runtime", () => {
  it("builds from the data directory and reports that no model is configured", async () => {
    const runtime = await getRuntime();
    expect(runtime.llm).toMatchObject({ kind: "unavailable" });
    expect(runtime.data.cases.length).toBe(fixtures.cases.length);
    expect(await getRuntime()).toBe(runtime);
  });

  it("wires the real sanctions, statute and model libraries behind the three function types", async () => {
    const { deps } = await getRuntime();
    for (const c of fixtures.cases) {
      const real = deps.scoreFeatures(c.features);
      const reference = fixtures.deps.scoreFeatures(c.features);
      expect(real.probability, c.id).toBeCloseTo(reference.probability, 9);
      expect(real.band, c.id).toBe(reference.band);
      expect(real.conformal, c.id).toBe(reference.conformal);
      expect(real.contributions[0]?.feature, c.id).toBe(reference.contributions[0]?.feature);
    }
    expect(deps.screenName({ name: "Vladimir Putin" }).decision).toBe("hit");
    expect(deps.screenName({ name: "Elizabeth Carmichael-Wright" }).decision).toBe("clear");
    expect(deps.searchLaw("dishonestly makes a false representation", 3).length).toBeGreaterThan(0);
  });

  it("runs a whole investigation on the real libraries and produces a verified report", async () => {
    const runtime = await getRuntime();
    const c = findCase((x) => x.truth.isFraud && x.ringId !== null, "a ring fraud");
    const events: unknown[] = [];
    const report = await investigate({ caseFile: c, deps: runtime.deps, data: runtime.data, planner: "playbook", emit: (e) => events.push(e) });
    expect(verifyReport(report, runtime.data).ok).toBe(true);
    expect(report.evidence.map((e) => e.tool)).toEqual(expect.arrayContaining(["get_case", "score_claim", "screen_payee", "ring_report"]));
    expect(events.length).toBeGreaterThan(5);
  });
});

describe("real dependencies that cannot load", () => {
  it("names the library that is missing its data", async () => {
    vi.stubEnv("CLAIMSCOPE_DATA_DIR", `${FIXTURE_DIR}-does-not-exist`);
    clearDataCache();
    await expect(loadRealDeps()).rejects.toThrowError(DepsUnavailableError);
    await expect(loadRealDeps()).rejects.toThrowError(/web\/lib\/(law|model)/);
    vi.stubEnv("CLAIMSCOPE_DATA_DIR", FIXTURE_DIR);
    clearDataCache();
  });
});
