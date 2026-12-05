import { describe, expect, it } from "vitest";
import { activeFilters, parseTriageState, sortedBy, toListQuery, triageHref } from "./query";

describe("parseTriageState", () => {
  it("falls back to the test split ranked by risk when nothing is set", () => {
    const state = parseTriageState({});
    expect(state).toMatchObject({ split: "test", sort: "risk", order: "desc", page: 1, ringOnly: false, search: "" });
  });

  it("ignores values that are not in the contract instead of failing", () => {
    const state = parseTriageState({ band: "extreme", type: "boat", sort: "colour", page: "-4", split: "future" });
    expect(state.band).toBeUndefined();
    expect(state.claimType).toBeUndefined();
    expect(state.sort).toBe("risk");
    expect(state.page).toBe(1);
    expect(state.split).toBe("test");
  });

  it("reads known filters, the first of repeated values, and clamps the search text", () => {
    const state = parseTriageState({ band: ["high", "low"], type: "theft", q: ` ${"x".repeat(100)} `, ring: "1" });
    expect(state.band).toBe("high");
    expect(state.claimType).toBe("theft");
    expect(state.search).toHaveLength(60);
    expect(state.ringOnly).toBe(true);
  });

  it("sorts ids ascending by default", () => {
    expect(parseTriageState({ sort: "id" }).order).toBe("asc");
  });
});

describe("triageHref", () => {
  it("round-trips a state and leaves defaults out of the link", () => {
    const state = parseTriageState({ band: "critical", sort: "amount", order: "asc", page: "3" });
    const href = triageHref(state);
    expect(href).toBe("/triage?band=critical&sort=amount&order=asc&page=3");
    const query = new URLSearchParams(href.split("?")[1]);
    expect(parseTriageState(Object.fromEntries(query))).toEqual(state);
    expect(triageHref(parseTriageState({}))).toBe("/triage");
  });
});

describe("sortedBy", () => {
  it("flips the order on the same column and resets the page", () => {
    const state = parseTriageState({ page: "4" });
    const flipped = sortedBy(state, "risk");
    expect(flipped.order).toBe("asc");
    expect(flipped.page).toBe(1);
  });

  it("starts a new column at its natural order", () => {
    expect(sortedBy(parseTriageState({}), "id").order).toBe("asc");
    expect(sortedBy(parseTriageState({}), "amount").order).toBe("desc");
  });
});

describe("toListQuery and activeFilters", () => {
  it("turns the page number into an offset", () => {
    expect(toListQuery(parseTriageState({ page: "3" })).offset).toBe(100);
  });

  it("offers one chip per filter and each chip removes only its own filter", () => {
    const state = parseTriageState({ band: "high", trap: "missing_data" });
    const chips = activeFilters(state, {});
    expect(chips.map((chip) => chip.key)).toEqual(["band", "trap"]);
    expect(chips[0].without.band).toBeUndefined();
    expect(chips[0].without.trap).toBe("missing_data");
  });
});
