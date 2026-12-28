import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RingMembers, type MemberRow } from "./RingMembers";

const row = (claimId: string, amountClaimed: number | null): MemberRow => ({
  claimId,
  sharedKinds: ["phone"],
  amountClaimed,
  lossDate: amountClaimed === null ? null : "2024-03-01",
});

describe("RingMembers", () => {
  it("links only the members that have a case file", () => {
    const html = renderToStaticMarkup(createElement(RingMembers, { ringId: "RING-0001", rows: [row("CLM-000001", 1200), row("CLM-000002", null)] }));
    expect(html).toContain('href="/case/CLM-000001"');
    expect(html).not.toContain('href="/case/CLM-000002"');
    expect(html).toContain("CLM-000002");
    expect(html).toContain("no case file");
  });
});
