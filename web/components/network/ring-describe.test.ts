import { describe, expect, it } from "vitest";
import { Ring } from "@/lib/contracts/rings";
import fixtureRings from "../../tests/fixtures/data/rings.json";
import { describeLinks, describeNode, membersOf, miniSummary, neighbourhood, nodeAriaLabel, ringHeadline } from "./ring-describe";
import { layoutRing } from "./ring-layout";

const rings = Ring.array().parse(fixtureRings);
const first = rings[0];

describe("ringHeadline", () => {
  it("is built from the link counts, strongest tier first", () => {
    expect(ringHeadline({ id: "RING-0004", size: 4, linkSummary: { phone: 1, bank: 2 } })).toBe(
      "RING-0004 links 4 claims through 1 shared phone number and 2 shared bank accounts.",
    );
  });

  it("lists three or more kinds with commas and a final and", () => {
    expect(ringHeadline({ id: "RING-0001", size: 5, linkSummary: { phone: 1, address: 1, repairer: 3 } })).toBe(
      "RING-0001 links 5 claims through 1 shared phone number, 1 shared address and 3 shared repairers.",
    );
  });

  it("says plainly when nothing is shared", () => {
    expect(ringHeadline({ id: "RING-0009", size: 2, linkSummary: {} })).toBe(
      "RING-0009 holds 2 claims and no shared items are recorded.",
    );
  });
});

describe("miniSummary", () => {
  it("names the strongest link and its tier", () => {
    expect(miniSummary({ id: "RING-0001", size: 5, linkSummary: { address: 4, bank: 1 }, weakLinksOnly: false })).toBe(
      "5 claims in RING-0001. Strongest link: bank account (strong).",
    );
  });

  it("warns that a weak-only ring is not evidence", () => {
    const text = miniSummary({ id: "RING-0005", size: 4, linkSummary: { address: 1, repairer: 1 }, weakLinksOnly: true });
    expect(text).toContain("weak links only");
    expect(text).toContain("not evidence of a ring");
  });

  it("handles a ring with no recorded links", () => {
    expect(miniSummary({ id: "RING-0007", size: 1, linkSummary: {}, weakLinksOnly: false })).toBe(
      "1 claim in RING-0007, with no shared items recorded.",
    );
  });
});

describe("membersOf", () => {
  it("lists each claim once with the kinds of shared item it is attached to, strongest first", () => {
    const members = membersOf(first);
    expect(members.map((m) => m.claimId)).toEqual(first.claimIds);
    expect(members[0].sharedKinds).toEqual(["phone", "bank", "address", "repairer", "solicitor"]);
  });

  it("gives a claim with no links an empty list", () => {
    const lonely: Ring = {
      ...first,
      claimIds: ["CLM-000001", "CLM-000002"],
      nodes: [
        { id: "CLM-000001", kind: "claim", label: "CLM-000001" },
        { id: "CLM-000002", kind: "claim", label: "CLM-000002" },
        { id: "phone:P1", kind: "phone", label: "phone P1" },
      ],
      links: [{ source: "CLM-000001", target: "phone:P1", kind: "phone" }],
    };
    const [one, two] = membersOf(lonely);
    expect(one.sharedKinds).toEqual(["phone"]);
    expect(two.sharedKinds).toEqual([]);
  });
});

describe("describeLinks", () => {
  it("writes one row per link with the claim first and the shared item second", () => {
    const rows = describeLinks(first);
    expect(rows).toHaveLength(first.links.length);
    expect(rows[0]).toMatchObject({ from: "CLM-000063", to: "PH-0064", kind: "phone", strength: "strong" });
  });

  it("puts the claim first even when the link is stored the other way round", () => {
    const flipped: Ring = { ...first, links: first.links.map((l) => ({ ...l, source: l.target, target: l.source })) };
    expect(describeLinks(flipped)[0].from).toBe("CLM-000063");
  });
});

describe("describeNode", () => {
  const layout = layoutRing(first, 720, 480);

  it("says which claims share an entity and how strong the link is", () => {
    const phone = describeNode(layout, "phone:PH-0064");
    expect(phone?.title).toBe("Phone PH-0064");
    expect(phone?.detail).toContain("5 claims share this (strong link)");
    expect(phone?.detail).toContain("CLM-000063");
  });

  it("says which shared items a claim is attached to", () => {
    const claim = describeNode(layout, "CLM-000063");
    expect(claim?.title).toBe("Claim CLM-000063");
    expect(claim?.detail).toContain("phone PH-0064");
    expect(claim?.detail).toContain("bank account BK-0064");
  });

  it("returns null for an unknown id", () => {
    expect(describeNode(layout, "nope")).toBeNull();
  });
});

describe("neighbourhood", () => {
  const layout = layoutRing(first, 720, 480);

  it("for a shared item holds every claim that shares it and only the links to them", () => {
    const near = neighbourhood(layout, "phone:PH-0064");
    expect(near.nodeIds.size).toBe(6);
    expect(near.linkIds.size).toBe(5);
    expect([...near.linkIds].every((id) => id.includes("phone:PH-0064"))).toBe(true);
  });

  it("for a claim holds the claim and the five shared items it is attached to", () => {
    const near = neighbourhood(layout, "CLM-000063");
    expect(near.nodeIds.size).toBe(6);
    expect(near.linkIds.size).toBe(5);
  });

  it("is just the node itself when it has no links", () => {
    const near = neighbourhood({ ...layout, links: [] }, "CLM-000063");
    expect([...near.nodeIds]).toEqual(["CLM-000063"]);
    expect(near.linkIds.size).toBe(0);
  });
});

describe("nodeAriaLabel", () => {
  it("combines kind, label and link count", () => {
    expect(nodeAriaLabel("bank", "BK-0064", 5)).toBe("Bank account BK-0064, 5 links");
    expect(nodeAriaLabel("claim", "CLM-000001", 1)).toBe("Claim CLM-000001, 1 link");
  });
});
