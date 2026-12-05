import { describe, expect, it } from "vitest";
import { ApiError, whatIfOf } from "./api-client";
import { ScoreResponse } from "./model/api";

const score = {
  raw: -1.2,
  probability: 0.23,
  band: "medium",
  conformal: "uncertain",
  contributions: [{ feature: "amount_ratio", value: 1.4, contribution: 0.31 }],
} as const;

const response = { caseId: "CLM-000047", baseline: score, whatIf: null, overridden: [], modelVersion: "2026-01-01" };

describe("score response", () => {
  it("accepts the documented envelope", () => {
    expect(ScoreResponse.safeParse({ ...response, whatIf: score, overridden: ["amount_ratio"] }).success).toBe(true);
  });

  it("rejects a bare score, so a route that drifts fails loudly", () => {
    expect(ScoreResponse.safeParse(score).success).toBe(false);
  });

  it("returns the edited score", () => {
    const edited = { ...score, probability: 0.61, band: "high" } as const;
    expect(whatIfOf(ScoreResponse.parse({ ...response, whatIf: edited })).probability).toBe(0.61);
  });

  it("refuses an answer with no edited score", () => {
    expect(() => whatIfOf(ScoreResponse.parse(response))).toThrow(ApiError);
  });
});
