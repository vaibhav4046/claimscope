import { describe, expect, it } from "vitest";
import { scoreText, thresholdText } from "./score-text";

describe("scoreText", () => {
  it("cuts to three decimals and never rounds up across a threshold", () => {
    expect(scoreText(0.9199)).toBe("0.919");
    expect(scoreText(0.99996)).toBe("0.999");
    expect(scoreText(0.8731)).toBe("0.873");
    expect(scoreText(0.8739)).toBe("0.873");
  });

  it("follows the real float: 0.6 + 0.32 is just under 0.92, so it prints under 0.92", () => {
    const sum = 0.6 + 0.32;
    expect(sum < 0.92).toBe(true);
    expect(scoreText(sum)).toBe("0.919");
  });

  it("keeps exact values exact despite float noise", () => {
    for (const exact of [0.92, 0.8, 0.85, 0.5, 0.07, 0.29]) {
      expect(scoreText(exact), String(exact)).toBe(exact.toFixed(3));
    }
    expect(scoreText(0)).toBe("0.000");
    expect(scoreText(1)).toBe("1.000");
  });

  it("never prints a score as meeting a threshold it is below", () => {
    const hit = 0.92;
    for (let value = 0.9; value < 1; value += 0.0001) {
      if (value < hit) expect(Number(scoreText(value)) < hit, String(value)).toBe(true);
    }
  });
});

describe("thresholdText", () => {
  it("drops a trailing zero only", () => {
    expect(thresholdText(0.92)).toBe("0.92");
    expect(thresholdText(0.8)).toBe("0.80");
    expect(thresholdText(0.915)).toBe("0.915");
    expect(thresholdText(0.5)).toBe("0.50");
  });
});
