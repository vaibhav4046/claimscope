import { describe, expect, it } from "vitest";
import { addressWithQuery, parseResultCount, readQueryParam, validateLawQuery } from "./law-input";

describe("validateLawQuery", () => {
  it("accepts 3 to 300 characters and returns the trimmed text", () => {
    expect(validateLawQuery("  false representation ")).toEqual({ ok: true, query: "false representation" });
    expect(validateLawQuery("abc").ok).toBe(true);
    expect(validateLawQuery("x".repeat(300)).ok).toBe(true);
  });

  it("rejects an empty or blank query", () => {
    expect(validateLawQuery("")).toEqual({ ok: false, message: "Enter a phrase to search for." });
    expect(validateLawQuery("   ")).toEqual({ ok: false, message: "Enter a phrase to search for." });
  });

  it("rejects one or two characters, even with padding", () => {
    expect(validateLawQuery("ab")).toEqual({ ok: false, message: "Use at least 3 characters." });
    expect(validateLawQuery("  a  ").ok).toBe(false);
  });

  it("rejects 301 characters and says how long the text was", () => {
    expect(validateLawQuery("x".repeat(301))).toEqual({
      ok: false,
      message: "Use 300 characters or fewer (this has 301).",
    });
  });
});

describe("parseResultCount", () => {
  it("reads the three offered counts (the route allows at most 8)", () => {
    expect([parseResultCount("3"), parseResultCount("5"), parseResultCount("8")]).toEqual([3, 5, 8]);
  });

  it("falls back to 5 for anything else", () => {
    for (const raw of ["", "0", "4", "10", "ten", "5.0"]) expect(parseResultCount(raw), raw).toBe(5);
  });
});

describe("readQueryParam", () => {
  it("returns the trimmed text, the first of repeated values, or an empty string", () => {
    expect(readQueryParam(" fraud ")).toBe("fraud");
    expect(readQueryParam(["first", "second"])).toBe("first");
    expect(readQueryParam([])).toBe("");
    expect(readQueryParam(undefined)).toBe("");
  });
});

describe("addressWithQuery", () => {
  it("sets q and encodes spaces and punctuation", () => {
    expect(addressWithQuery("https://claimscope.example/law", "false representation & gain")).toBe(
      "/law?q=false+representation+%26+gain",
    );
  });

  it("replaces an existing q and keeps other params and the hash", () => {
    expect(addressWithQuery("https://claimscope.example/law?q=old&utm=1#results", "new")).toBe(
      "/law?q=new&utm=1#results",
    );
  });
});
