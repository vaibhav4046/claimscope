import { describe, expect, it } from "vitest";
import { bandShift, filterFeatures, formatPointsChange, groupFeatures, parseDrafts } from "./whatIfLogic";

const FEATURES = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`f${String(index).padStart(2, "0")}`, index]));

describe("groupFeatures", () => {
  it("leads with the 12 largest absolute contributions and keeps the rest alphabetical", () => {
    const contributions = Array.from({ length: 14 }, (_, index) => ({
      feature: `f${String(index).padStart(2, "0")}`,
      value: index,
      contribution: index % 2 === 0 ? index : -index,
    }));
    const { primary, rest } = groupFeatures(FEATURES, contributions);
    expect(primary).toHaveLength(12);
    expect(primary.slice(0, 3)).toEqual(["f13", "f12", "f11"]);
    expect(primary).not.toContain("f00");
    expect(rest).toEqual(["f00", "f01", "f14", "f15", "f16", "f17", "f18", "f19"]);
    expect(new Set([...primary, ...rest]).size).toBe(20);
  });

  it("ignores contributions for features the case does not have, and duplicates", () => {
    const { primary } = groupFeatures({ a: 1, b: 2 }, [
      { feature: "ghost", value: 0, contribution: 9 },
      { feature: "a", value: 1, contribution: 1 },
      { feature: "a", value: 1, contribution: 0.5 },
    ]);
    expect(primary).toEqual(["a"]);
  });
});

describe("parseDrafts", () => {
  const baseline = { amount: 1000, night: 0, ratio: 0.5 };

  it("sends only values that differ from the baseline", () => {
    const parsed = parseDrafts(baseline, { amount: "2500", night: "0", ratio: "0.5" });
    expect(parsed.overrides).toEqual({ amount: 2500 });
    expect(parsed.invalid).toEqual([]);
  });

  it("treats a value typed back to baseline, or with padding, as unchanged", () => {
    expect(parseDrafts(baseline, { amount: " 1000 " }).overrides).toEqual({});
  });

  it("flags empty and non-numeric text as invalid and sends nothing for it", () => {
    const parsed = parseDrafts(baseline, { amount: "", night: "abc", ratio: "Infinity" });
    expect(parsed.invalid.sort()).toEqual(["amount", "night", "ratio"]);
    expect(parsed.overrides).toEqual({});
  });

  it("ignores drafts for unknown features", () => {
    expect(parseDrafts(baseline, { ghost: "5" })).toEqual({ overrides: {}, invalid: [] });
  });

  it("accepts negatives and decimals", () => {
    expect(parseDrafts(baseline, { ratio: "-0.25" }).overrides).toEqual({ ratio: -0.25 });
  });
});

describe("formatPointsChange", () => {
  it("signs the change in percentage points", () => {
    expect(formatPointsChange(0.12, 0.181)).toBe("+6.1 pp");
    expect(formatPointsChange(0.3, 0.2)).toBe("-10.0 pp");
  });

  it("shows no sign when the change rounds to nothing", () => {
    expect(formatPointsChange(0.1, 0.1)).toBe("0.0 pp");
    expect(formatPointsChange(0.1, 0.10004)).toBe("0.0 pp");
    expect(formatPointsChange(0.1, 0.09996)).toBe("0.0 pp");
  });
});

describe("bandShift", () => {
  it("says whether the band went up, down or stayed", () => {
    expect(bandShift("low", "high")).toBe("raised");
    expect(bandShift("critical", "medium")).toBe("lowered");
    expect(bandShift("high", "high")).toBe("unchanged");
  });
});

describe("filterFeatures", () => {
  const names = ["claim_amount_ratio", "night_loss", "days_since_inception"];
  const descriptions = { night_loss: "Loss between 22:00 and 05:00" };

  it("returns everything for a blank query", () => {
    expect(filterFeatures(names, "  ", descriptions)).toEqual(names);
  });

  it("matches the code name, the readable name and the description", () => {
    expect(filterFeatures(names, "amount_ratio", descriptions)).toEqual(["claim_amount_ratio"]);
    expect(filterFeatures(names, "since inception", descriptions)).toEqual(["days_since_inception"]);
    expect(filterFeatures(names, "22:00", descriptions)).toEqual(["night_loss"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterFeatures(names, "zzz", descriptions)).toEqual([]);
  });
});
