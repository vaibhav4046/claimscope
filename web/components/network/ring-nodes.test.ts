import { describe, expect, it } from "vitest";
import { capNodes, claimIdOfNode, cleanGraph, degreeMap, displayLabel, shortLabel } from "./ring-nodes";
import type { RingLink, RingNode } from "@/lib/contracts/rings";

const claim = (id: string): RingNode => ({ id, kind: "claim", label: id });
const link = (source: string, target: string): RingLink => ({ source, target, kind: "phone" });

describe("displayLabel", () => {
  it("strips the kind prefix the data puts on entity labels", () => {
    expect(displayLabel({ kind: "phone", label: "phone PH-0064" })).toBe("PH-0064");
    expect(displayLabel({ kind: "bank", label: "Bank BK-0001" })).toBe("BK-0001");
  });

  it("leaves other labels alone", () => {
    expect(displayLabel({ kind: "claim", label: "CLM-000063" })).toBe("CLM-000063");
    expect(displayLabel({ kind: "address", label: "12 High Street" })).toBe("12 High Street");
  });
});

describe("shortLabel", () => {
  it("shortens long text to the limit including the ellipsis", () => {
    const out = shortLabel("12 Long Road, Northampton", 14);
    expect(out).toHaveLength(14);
    expect(out.endsWith("...")).toBe(true);
  });

  it("keeps short text as is", () => {
    expect(shortLabel("PH-0064")).toBe("PH-0064");
  });
});

describe("claimIdOfNode", () => {
  const members = new Set(["CLM-000001"]);

  it("matches on id or label, and only for ring members", () => {
    expect(claimIdOfNode({ id: "CLM-000001", kind: "claim", label: "x" }, members)).toBe("CLM-000001");
    expect(claimIdOfNode({ id: "claim:1", kind: "claim", label: "CLM-000001" }, members)).toBe("CLM-000001");
    expect(claimIdOfNode({ id: "CLM-000009", kind: "claim", label: "CLM-000009" }, members)).toBeNull();
  });

  it("is null for entity nodes even when the id matches", () => {
    expect(claimIdOfNode({ id: "CLM-000001", kind: "phone", label: "p" }, members)).toBeNull();
  });
});

describe("cleanGraph", () => {
  it("removes repeated nodes, dangling links, self links and repeated links", () => {
    const graph = cleanGraph({
      nodes: [claim("a"), claim("b"), claim("a")],
      links: [link("a", "b"), link("a", "b"), link("a", "a"), link("a", "ghost"), link("ghost", "b")],
    });
    expect(graph.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(graph.links).toEqual([link("a", "b")]);
  });
});

describe("capNodes", () => {
  it("returns the graph untouched when it fits", () => {
    const graph = { nodes: [claim("a"), claim("b")], links: [link("a", "b")] };
    expect(capNodes(graph, 5)).toBe(graph);
  });

  it("keeps the best-connected nodes and only the links among them", () => {
    const nodes = ["hub", "a", "b", "c", "lonely"].map(claim);
    const links = [link("hub", "a"), link("hub", "b"), link("hub", "c"), link("a", "b")];
    const capped = capNodes({ nodes, links }, 3);
    expect(capped.nodes.map((n) => n.id).sort()).toEqual(["a", "b", "hub"]);
    expect(capped.links).toEqual([link("hub", "a"), link("hub", "b"), link("a", "b")]);
  });

  it("breaks degree ties by id so the cut is stable", () => {
    const nodes = ["z", "y", "x", "w"].map(claim);
    const capped = capNodes({ nodes, links: [] }, 2);
    expect(capped.nodes.map((n) => n.id).sort()).toEqual(["w", "x"]);
  });
});

describe("degreeMap", () => {
  it("counts every link end", () => {
    const degree = degreeMap({ nodes: [claim("a"), claim("b"), claim("c")], links: [link("a", "b"), link("a", "c")] });
    expect(degree.get("a")).toBe(2);
    expect(degree.get("b")).toBe(1);
  });
});
