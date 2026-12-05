import { describe, expect, it } from "vitest";
import { Ring } from "@/lib/contracts/rings";
import fixtureRings from "../../tests/fixtures/data/rings.json";
import { textWidth } from "./label-placement";
import { LABEL_FONT_SIZE, layoutRing, type RingLayout } from "./ring-layout";
import { MAX_NODES } from "./ring-nodes";

const WIDTH = 720;
const HEIGHT = 480;
const KINDS = ["phone", "email", "bank", "vehicle", "address", "repairer", "solicitor"] as const;

/** A ring with `claims` claim nodes and `entities` shared items, each shared by three claims. */
function syntheticRing(claims: number, entities: number): Ring {
  const claimIds = Array.from({ length: claims }, (_, i) => `CLM-${String(i + 1).padStart(6, "0")}`);
  const nodes: Ring["nodes"] = claimIds.map((id) => ({ id, kind: "claim", label: id }));
  const links: Ring["links"] = [];
  for (let e = 0; e < entities; e += 1) {
    const kind = KINDS[e % KINDS.length];
    const id = `${kind}:X${e}`;
    nodes.push({ id, kind, label: `${kind} X${e}` });
    for (const offset of [0, 3, 7]) links.push({ source: claimIds[(e + offset) % claims], target: id, kind });
  }
  return {
    id: "RING-9999",
    claimIds,
    size: claims,
    totalClaimed: 1000,
    score: 0.5,
    linkSummary: {},
    weakLinksOnly: false,
    nodes,
    links,
    truthFraudShare: 0,
  };
}

const fixtures = Ring.array().parse(fixtureRings);

function expectInsideAndFinite(layout: RingLayout) {
  for (const node of layout.nodes) {
    expect(Number.isFinite(node.x) && Number.isFinite(node.y)).toBe(true);
    expect(node.x).toBeGreaterThanOrEqual(0);
    expect(node.x).toBeLessThanOrEqual(layout.width);
    expect(node.y).toBeGreaterThanOrEqual(0);
    expect(node.y).toBeLessThanOrEqual(layout.height);
  }
}

describe("layoutRing", () => {
  it("is deterministic: the same ring gives identical positions every time", () => {
    const ring = syntheticRing(24, 30);
    expect(JSON.stringify(layoutRing(ring, WIDTH, HEIGHT))).toBe(JSON.stringify(layoutRing(ring, WIDTH, HEIGHT)));
  });

  it("places every node of every fixture ring at finite coordinates inside the canvas", () => {
    expect(fixtures.length).toBeGreaterThan(0);
    for (const ring of fixtures) {
      const layout = layoutRing(ring, WIDTH, HEIGHT);
      expect(layout.nodes).toHaveLength(ring.nodes.length);
      expectInsideAndFinite(layout);
    }
  });

  it("stays inside a small canvas as well as a large one", () => {
    expectInsideAndFinite(layoutRing(syntheticRing(12, 20), 360, 200));
    expectInsideAndFinite(layoutRing(syntheticRing(12, 20), 1200, 700));
  });

  it("keeps nodes apart: no two marks sit on top of each other", () => {
    const layout = layoutRing(syntheticRing(20, 25), WIDTH, HEIGHT);
    for (let i = 0; i < layout.nodes.length; i += 1) {
      for (let j = i + 1; j < layout.nodes.length; j += 1) {
        const a = layout.nodes[i];
        const b = layout.nodes[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(3);
      }
    }
  });

  it("guards at 120 nodes, keeping the best-connected and saying how many were left out", () => {
    const ring = syntheticRing(110, 60);
    const layout = layoutRing(ring, WIDTH, HEIGHT);
    expect(ring.nodes.length).toBe(170);
    expect(layout.nodes).toHaveLength(MAX_NODES);
    expect(layout.totalNodes).toBe(170);
    expect(layout.hiddenNodes).toBe(50);
    const placed = new Set(layout.nodes.map((n) => n.id));
    for (const link of layout.links) {
      expect(placed.has(link.source) && placed.has(link.target)).toBe(true);
    }
    expect(layout.nodes.filter((n) => n.kind !== "claim")).toHaveLength(60);
    expectInsideAndFinite(layout);
  });

  it("reports nothing hidden when the ring fits", () => {
    const layout = layoutRing(fixtures[0], WIDTH, HEIGHT);
    expect(layout.hiddenNodes).toBe(0);
    expect(layout.totalNodes).toBe(fixtures[0].nodes.length);
  });

  it("gives claim nodes their case id and entity nodes none", () => {
    const layout = layoutRing(fixtures[0], WIDTH, HEIGHT);
    const claims = layout.nodes.filter((n) => n.kind === "claim");
    expect(claims.map((n) => n.claimId).sort()).toEqual([...fixtures[0].claimIds].sort());
    expect(layout.nodes.filter((n) => n.kind !== "claim").every((n) => n.claimId === null)).toBe(true);
  });

  it("survives links that point at missing nodes by dropping them", () => {
    const ring = syntheticRing(6, 4);
    const broken: Ring = { ...ring, links: [...ring.links, { source: "ghost", target: "CLM-000001", kind: "phone" }] };
    const layout = layoutRing(broken, WIDTH, HEIGHT);
    expect(layout.links).toHaveLength(ring.links.length);
  });

  it("draws every label of a small ring and hides some labels of a crowded one", () => {
    const small = layoutRing(fixtures[5], WIDTH, HEIGHT);
    expect(small.nodes.every((n) => n.labelVisible)).toBe(true);
    const crowded = layoutRing(syntheticRing(60, 50), WIDTH, HEIGHT);
    expect(crowded.nodes.some((n) => !n.labelVisible)).toBe(true);
    expect(crowded.links.some((l) => !l.labelVisible)).toBe(true);
  });

  it("flips a label to the left of its mark when the right side would leave the canvas", () => {
    const narrow = 300;
    const layout = layoutRing(syntheticRing(12, 12), narrow, 700);
    const claims = layout.nodes.filter((n) => n.kind === "claim");
    const widest = textWidth(claims[0].text, LABEL_FONT_SIZE);
    const nearRightEdge = claims.filter((n) => n.x + n.r + widest > narrow);
    expect(nearRightEdge.length).toBeGreaterThan(0);
    expect(nearRightEdge.every((n) => n.labelSide === "left")).toBe(true);
  });

  it("only marks a label visible when it lies fully inside the canvas", () => {
    const layout = layoutRing(syntheticRing(40, 40), WIDTH, HEIGHT);
    for (const node of layout.nodes.filter((n) => n.labelVisible)) {
      const w = textWidth(node.text, LABEL_FONT_SIZE);
      const edge = node.labelSide === "right" ? node.x + node.r + w : node.x - node.r - w;
      expect(edge).toBeGreaterThanOrEqual(0);
      expect(edge).toBeLessThanOrEqual(WIDTH);
    }
  });

  it("pulls a node with no links in against the cluster instead of letting it drift to the edge", () => {
    const base = syntheticRing(10, 6);
    const loner = { id: "CLM-999999", kind: "claim" as const, label: "CLM-999999" };
    const ring: Ring = { ...base, claimIds: [...base.claimIds, loner.id], nodes: [...base.nodes, loner] };
    const layout = layoutRing(ring, WIDTH, HEIGHT);
    const others = layout.nodes.filter((n) => n.id !== loner.id);
    const placed = layout.nodes.find((n) => n.id === loner.id);
    const centre = {
      x: others.reduce((sum, n) => sum + n.x, 0) / others.length,
      y: others.reduce((sum, n) => sum + n.y, 0) / others.length,
    };
    expect(placed).toBeDefined();
    expect(Math.hypot((placed?.x ?? 0) - centre.x, (placed?.y ?? 0) - centre.y)).toBeLessThan(100);
  });

  it("flags a ring with many links as dense and a small one as not", () => {
    expect(layoutRing(syntheticRing(40, 40), WIDTH, HEIGHT).dense).toBe(true);
    expect(layoutRing(fixtures[0], WIDTH, HEIGHT).dense).toBe(false);
  });

  it("copes with a ring that has no links", () => {
    const ring: Ring = { ...syntheticRing(3, 0), links: [] };
    const layout = layoutRing(ring, WIDTH, HEIGHT);
    expect(layout.nodes).toHaveLength(3);
    expectInsideAndFinite(layout);
  });
});
