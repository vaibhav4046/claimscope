import { describe, expect, it } from "vitest";
import { checkOverride, describeDecision } from "./decision";

describe("checkOverride", () => {
  it("accepts a valid outcome with a reason and trims the reason", () => {
    expect(checkOverride("refer_siu", "  Ring link confirmed by phone.  ")).toEqual({
      ok: true,
      outcome: "refer_siu",
      reason: "Ring link confirmed by phone.",
    });
  });

  it("reports a missing outcome and a blank reason separately", () => {
    expect(checkOverride("", "   ")).toEqual({
      ok: false,
      errors: { outcome: "Choose the outcome you want to record.", reason: "Say why you are overriding the recommendation." },
    });
  });

  it("rejects an outcome the harness never offers", () => {
    const check = checkOverride("deny", "Not credible.");
    expect(check.ok).toBe(false);
    expect(!check.ok && check.errors).toEqual({ outcome: "Choose the outcome you want to record.", reason: null });
  });
});

describe("describeDecision", () => {
  const at = "2026-12-05T10:00:00.000Z";

  it("states an approval in words", () => {
    expect(describeDecision({ kind: "approved", outcome: "pay", at }, "pay")).toBe("You approved the recommendation: pay the claim.");
  });

  it("states a request for more information", () => {
    expect(describeDecision({ kind: "info_requested", outcome: "request_info", at }, "pay")).toBe(
      "You chose to request more information before deciding.",
    );
  });

  it("names both the recommendation and the override", () => {
    expect(describeDecision({ kind: "overridden", outcome: "pay", reason: "Documents checked.", at }, "refer_siu")).toBe(
      "You overrode the recommendation (refer to the special investigations unit) and chose: pay the claim.",
    );
  });
});
