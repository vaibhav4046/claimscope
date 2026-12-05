import { describe, expect, it } from "vitest";
import { loadSanctions, screenName } from "../lib/aml";
import type { CaseFile, SanctionsEntry } from "../lib/contracts";
import { TOOLS } from "../lib/harness/tools";
import { payeeRequest, type ScreenOutput } from "../lib/harness/tools/network";
import { findCase, loadFixtures } from "./fixtures/harness-support";

const { data, deps } = loadFixtures();
const template = findCase((c) => !c.truth.isFraud && c.truth.trap === null && c.ringId === null, "plain honest claim");

/** A claimant who lives at a UK postcode and is the payee, under a given name and birth year. */
function claimant(name: string, dobYear: number | null): CaseFile {
  return {
    ...template,
    claimant: { ...template.claimant, name, dobYear, postcodeDistrict: "SW1A" },
    payeeName: name,
  };
}

/** Screen with the real sanctions library, which is the one that scores country agreement. */
function screen(c: CaseFile): ScreenOutput {
  const result = TOOLS.screen_payee.execute({}, { caseFile: c, deps: { ...deps, screenName }, data, evidence: [] });
  if (!result.ok) throw new Error(result.error);
  return result.output as ScreenOutput;
}

/** Listed people who are not British, with a recorded birth year: the case the old request got wrong. */
function foreignListedPeople(limit: number): SanctionsEntry[] {
  return loadSanctions()
    .entries.filter(
      (e) =>
        e.type === "person" &&
        e.dobYears.length > 0 &&
        e.countries.some((code) => code.length === 2) &&
        !e.countries.includes("GB"),
    )
    .slice(0, limit);
}

describe("payeeRequest", () => {
  it("sends no country: a UK postcode is where the claimant lives, not their nationality", () => {
    expect(payeeRequest(claimant("Pat Example", 1980))).not.toHaveProperty("country");
  });

  it("sends the birth year only when the payee is the claimant", () => {
    expect(payeeRequest(claimant("Pat Example", 1980))).toMatchObject({ type: "person", dobYear: 1980 });
    const business: CaseFile = { ...claimant("Pat Example", 1980), payeeName: "Kerb and Sons Ltd" };
    const request = payeeRequest(business);
    expect(request.type).toBe("organisation");
    expect(request).not.toHaveProperty("dobYear");
  });

  it("leaves the birth year out when the claim does not have one", () => {
    expect(payeeRequest(claimant("Pat Example", null))).not.toHaveProperty("dobYear");
  });
});

describe("screen_payee with a UK claimant and a listed person who is not British", () => {
  const entries = foreignListedPeople(40);

  it("has entries to test with", () => {
    expect(entries.length).toBe(40);
  });

  it("confirms a true hit whose birth year matches", () => {
    const downgraded = entries
      .filter((e) => screen(claimant(e.primaryName, e.dobYears[0])).assessment !== "confirmed_hit")
      .map((e) => e.id);
    expect(downgraded).toEqual([]);
  });

  it("confirms a true hit whose birth year is absent from the claim", () => {
    const downgraded = entries.filter((e) => screen(claimant(e.primaryName, null)).assessment !== "confirmed_hit").map((e) => e.id);
    expect(downgraded).toEqual([]);
  });

  it("would have downgraded them when the postcode was sent as the claimant's country", () => {
    const wronglyDowngraded = entries.filter((e) => {
      const result = screenName({ name: e.primaryName, type: "person", dobYear: e.dobYears[0], country: "GB" });
      return !result.matches.some((m) => m.entryId === e.id && m.reasons.countryMatch !== false && m.score >= result.thresholds.hit);
    });
    expect(wronglyDowngraded.length).toBeGreaterThan(entries.length / 2);
  });

  it("still downgrades a birth year that contradicts the listed years: never a confirmed hit", () => {
    for (const e of entries.slice(0, 10)) {
      const contradicting = Math.max(...e.dobYears) + 30;
      const out = screen(claimant(e.primaryName, contradicting));
      expect(["name_collision", "unresolved_review"], e.id).toContain(out.assessment);
      const own = out.matches.find((m) => m.entryId === e.id);
      if (own !== undefined) expect(own.dobMatch, e.id).toBe(false);
    }
  });
});
