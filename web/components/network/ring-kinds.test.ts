import { describe, expect, it } from "vitest";
import { groupLinkSummary, isNodeKind, strengthOf, strongestKind, summariseLinks } from "./ring-kinds";

describe("strengthOf", () => {
  it("puts contact, bank and vehicle links in the strong tier, address in medium, suppliers in weak", () => {
    expect(strengthOf("phone")).toBe("strong");
    expect(strengthOf("email")).toBe("strong");
    expect(strengthOf("bank")).toBe("strong");
    expect(strengthOf("vehicle")).toBe("strong");
    expect(strengthOf("address")).toBe("medium");
    expect(strengthOf("repairer")).toBe("weak");
    expect(strengthOf("solicitor")).toBe("weak");
  });
});

describe("groupLinkSummary", () => {
  it("groups counts by tier in the fixed order and drops zero, negative and unknown entries", () => {
    const groups = groupLinkSummary({ repairer: 2, phone: 1, address: 3, bank: 0, mystery: 9, email: -1 });
    expect(groups.map((g) => g.strength)).toEqual(["strong", "medium", "weak"]);
    expect(groups[0].items).toEqual([{ kind: "phone", name: "Phone", count: 1 }]);
    expect(groups[1].total).toBe(3);
    expect(groups[2].items.map((i) => i.kind)).toEqual(["repairer"]);
  });

  it("returns three empty tiers for an empty summary", () => {
    expect(groupLinkSummary({}).map((g) => g.total)).toEqual([0, 0, 0]);
  });
});

describe("strongestKind", () => {
  it("prefers a strong tier even when a weaker kind has more shared items", () => {
    expect(strongestKind({ phone: 1, address: 5, repairer: 8 })).toBe("phone");
  });

  it("picks the kind with the most shared items inside the top tier", () => {
    expect(strongestKind({ phone: 1, bank: 3, vehicle: 2 })).toBe("bank");
  });

  it("falls back to weak kinds, and to null when nothing is shared", () => {
    expect(strongestKind({ solicitor: 1 })).toBe("solicitor");
    expect(strongestKind({})).toBeNull();
  });
});

describe("summariseLinks", () => {
  it("writes strongest tier first", () => {
    expect(summariseLinks({ repairer: 1, address: 1, phone: 2 })).toBe("2 phone, 1 address, 1 repairer");
  });

  it("says none when there is nothing to list", () => {
    expect(summariseLinks({})).toBe("none");
  });
});

describe("isNodeKind", () => {
  it("accepts contract kinds only", () => {
    expect(isNodeKind("bank")).toBe(true);
    expect(isNodeKind("bank account")).toBe(false);
  });
});
