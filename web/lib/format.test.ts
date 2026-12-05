import { describe, expect, it } from "vitest";
import { formatBytes, formatDate, formatGbp, humanise, plural } from "./format";

describe("formatBytes", () => {
  it("keeps small sizes in bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
  });

  it("steps up one decimal at a time", () => {
    expect(formatBytes(1000)).toBe("1.0 KB");
    expect(formatBytes(1_084_649)).toBe("1.1 MB");
    expect(formatBytes(12_539_203)).toBe("12.5 MB");
  });

  it("stops at gigabytes", () => {
    expect(formatBytes(3_200_000_000_000)).toBe("3200.0 GB");
  });
});

describe("shared formatters", () => {
  it("formats pounds and dates in a fixed locale", () => {
    expect(formatGbp(4298)).toBe("£4,298");
    expect(formatDate("2024-03-05")).toBe("5 Mar 2024");
    expect(formatDate("not a date")).toBe("not a date");
  });

  it("humanises codes and pluralises with the count", () => {
    expect(humanise("early_claim")).toBe("Early claim");
    expect(plural(1, "day")).toBe("1 day");
    expect(plural(2, "match", "matches")).toBe("2 matches");
  });
});
