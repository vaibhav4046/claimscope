import { describe, expect, it } from "vitest";
import { formatFeatureValue, formatSigned, layoutContributions } from "./contributionLayout";

describe("layoutContributions", () => {
  const rows = layoutContributions([
    { feature: "days_since_inception", value: 12, contribution: -0.5 },
    { feature: "amount_ratio", value: 2.4, contribution: 1.0 },
    { feature: "night_loss", value: 1, contribution: 0.25 },
  ]);

  it("sorts by absolute contribution, largest first", () => {
    expect(rows.map((row) => row.feature)).toEqual(["amount_ratio", "days_since_inception", "night_loss"]);
  });

  it("scales bars from the zero axis so the longest reaches half the track", () => {
    expect(rows.map((row) => row.widthPercent)).toEqual([50, 25, 12.5]);
  });

  it("names the direction and humanises the feature", () => {
    expect(rows[0]).toMatchObject({ label: "Amount ratio", direction: "raises" });
    expect(rows[1].direction).toBe("lowers");
  });

  it("keeps a tiny contribution visible and an exact zero empty", () => {
    const tiny = layoutContributions([
      { feature: "big", value: 1, contribution: 10 },
      { feature: "small", value: 1, contribution: 0.001 },
      { feature: "none", value: 1, contribution: 0 },
    ]);
    expect(tiny.find((row) => row.feature === "small")?.widthPercent).toBe(0.75);
    expect(tiny.find((row) => row.feature === "none")).toMatchObject({ widthPercent: 0, direction: "neutral" });
  });

  it("breaks ties by name and handles empty and all-zero input", () => {
    const tied = layoutContributions([
      { feature: "b", value: 0, contribution: 1 },
      { feature: "a", value: 0, contribution: -1 },
    ]);
    expect(tied.map((row) => row.feature)).toEqual(["a", "b"]);
    expect(layoutContributions([])).toEqual([]);
    expect(layoutContributions([{ feature: "z", value: 0, contribution: 0 }])[0].widthPercent).toBe(0);
  });

  it("does not mutate its input", () => {
    const input = [
      { feature: "a", value: 0, contribution: 0.1 },
      { feature: "b", value: 0, contribution: 0.9 },
    ];
    layoutContributions(input);
    expect(input.map((item) => item.feature)).toEqual(["a", "b"]);
  });
});

describe("formatSigned", () => {
  it("prints a sign, using a plain hyphen for negatives", () => {
    expect(formatSigned(0.824)).toBe("+0.82");
    expect(formatSigned(-0.314)).toBe("-0.31");
  });

  it("prints a value that rounds to zero without a sign", () => {
    expect(formatSigned(0.001)).toBe("0.00");
    expect(formatSigned(-0.001)).toBe("0.00");
  });
});

describe("formatFeatureValue", () => {
  it("shows whole numbers plainly and trims long decimals", () => {
    expect(formatFeatureValue(12)).toBe("12");
    expect(formatFeatureValue(2.3456)).toBe("2.35");
    expect(formatFeatureValue(-1234.5)).toBe("-1,234.5");
  });
});
