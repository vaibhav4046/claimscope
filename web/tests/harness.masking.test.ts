import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CaseFile, ModelBundle, SCENARIO_CODES } from "../lib/contracts";
import { ABLATIONS, UNMASKED_ABLATIONS } from "../lib/harness/eval/ablations";
import { COLLISION_MASK, RING_MASK, SCENARIO_MASK, maskFeatures, type FeatureMask } from "../lib/harness/eval/masking";
import { loadFixtures } from "./fixtures/harness-support";

const REAL_DIR = join(__dirname, "..", "data");
const readReal = (file: string): unknown => JSON.parse(readFileSync(join(REAL_DIR, file), "utf8"));

const fixtures = loadFixtures();
const MASKS: Record<string, FeatureMask> = { ring: RING_MASK, collision: COLLISION_MASK, scenarios: SCENARIO_MASK };

describe("maskFeatures", () => {
  const c = fixtures.cases[0];
  const [first, second] = Object.keys(c.features);

  it("sets only the named features and leaves the case it was given untouched", () => {
    const before = { ...c.features };
    const masked = maskFeatures(c, { [first]: 12345 });
    expect(masked.features[first]).toBe(12345);
    expect(masked.features[second]).toBe(c.features[second]);
    expect(Object.keys(masked.features)).toEqual(Object.keys(c.features));
    expect(c.features).toEqual(before);
    expect(masked).not.toBe(c);
    expect(masked.documents).toBe(c.documents);
  });

  it("is the identity for an empty mask", () => {
    expect(maskFeatures(c, {}).features).toEqual(c.features);
  });

  it("throws on a feature the case does not have, naming the case and the feature", () => {
    expect(() => maskFeatures(c, { [first]: 0, no_such_feature: 0 })).toThrow(`cannot mask feature(s) no_such_feature: ${c.id}`);
  });

  it("does not mistake a prototype property for a feature", () => {
    expect(() => maskFeatures(c, { toString: 0 })).toThrow(/cannot mask feature/);
  });
});

describe("the masks against the real model and cases", () => {
  const bundle = ModelBundle.parse(readReal("model.json"));
  const names = new Set(bundle.features.map((f) => f.name));
  const real = CaseFile.array().parse(readReal("cases.json"));

  it.each(Object.entries(MASKS))("%s mask names only features the model scores", (_, mask) => {
    expect(Object.keys(mask).length).toBeGreaterThan(0);
    for (const name of Object.keys(mask)) expect(names.has(name), name).toBe(true);
  });

  it("masks every real case without a missing feature", () => {
    for (const c of real) for (const mask of Object.values(MASKS)) expect(() => maskFeatures(c, mask)).not.toThrow();
  });

  it("covers every scenario code, so a new rule cannot be left unmasked", () => {
    for (const code of SCENARIO_CODES) expect(SCENARIO_MASK[`scenario_${code}`], code).toBe(0);
  });

  it("uses the value the pipeline itself writes when there is nothing to report", () => {
    const counts = Object.keys(RING_MASK).filter((name) => name.endsWith("_prior_claims"));
    const unlinked = real.filter((c) => counts.every((name) => c.features[name] === RING_MASK[name]));
    expect(unlinked.length).toBeGreaterThan(0);
    for (const c of unlinked) {
      expect(c.features.strong_link_kinds).toBe(RING_MASK.strong_link_kinds);
      expect(c.features.scenario_shared_contact_cluster).toBe(RING_MASK.scenario_shared_contact_cluster);
    }
    const noCollision = real.filter((c) => c.features.collision_distance_m === COLLISION_MASK.collision_distance_m);
    expect(noCollision.length).toBeGreaterThan(0);
    for (const c of noCollision) expect(c.features.collision_casualty_gap).toBe(COLLISION_MASK.collision_casualty_gap);
    const bare = real.find((c) => c.features.scenario_count === 0);
    expect(bare).toBeDefined();
    for (const [name, value] of Object.entries(SCENARIO_MASK)) {
      if (name.startsWith("scenario_")) expect(bare?.features[name], name).toBe(value);
    }
  });

  it("changes the features of a case that has the signal, and only the masked ones", () => {
    const ringed = real.find((c) => c.features.strong_link_kinds > 0);
    expect(ringed).toBeDefined();
    if (ringed === undefined) return;
    const masked = maskFeatures(ringed, RING_MASK);
    expect(masked.features.strong_link_kinds).toBe(0);
    expect(masked.features.amount_claimed).toBe(ringed.features.amount_claimed);
    expect(masked.features.collision_distance_m).toBe(ringed.features.collision_distance_m);
  });
});

describe("ablation table", () => {
  it("pairs every tool ablation with a masked variant and says what each one is", () => {
    const masked = ABLATIONS.filter((a) => a.mask !== undefined);
    expect(masked.map((a) => a.name)).toEqual(["no_ring_report_masked", "no_collision_check_masked", "no_scenarios_masked"]);
    for (const a of masked) expect(a.description).toMatch(/masked, not retrained/);
    for (const a of UNMASKED_ABLATIONS.filter((x) => x.name.startsWith("no_"))) {
      expect(a.description).toMatch(/not an independent ablation/);
    }
    expect(UNMASKED_ABLATIONS.some((a) => a.mask !== undefined)).toBe(false);
  });

  it("keeps the model-only baseline in both lists", () => {
    expect(ABLATIONS.map((a) => a.name)).toContain("score_only");
    expect(UNMASKED_ABLATIONS.map((a) => a.name)).toContain("score_only");
  });

  it("never claims the removed tool removes the information", () => {
    for (const a of ABLATIONS) expect(a.description).not.toMatch(/independent signal|removes the information/i);
  });
});
