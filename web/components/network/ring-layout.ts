import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { NodeKind } from "@/lib/contracts/common";
import type { Ring } from "@/lib/contracts/rings";
import { chooseVisible, textWidth, type Box, type LabelCandidate, type Obstacle } from "./label-placement";
import { strengthOf, type LinkStrength } from "./ring-kinds";
import { capNodes, claimIdOfNode, cleanGraph, degreeMap, displayLabel, shortLabel, type Graph } from "./ring-nodes";

export const LABEL_FONT_SIZE = 12;

/**
 * A fixed tick count, a fixed seed (d3 uses its own seeded generator for jiggle) and a phyllotaxis
 * start make the layout a pure function of the ring. The server computes it once and the browser
 * only draws it, so the picture never moves, never differs between server and client, and needs
 * no motion handling.
 */
export const LAYOUT_TICKS = 300;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MAX_UPSCALE = 2.6;
const LINK_DISTANCE: Record<LinkStrength, number> = { strong: 80, medium: 96, weak: 116 };
/** Polygons reach a little past their nominal radius. */
const MARK_REACH = 1.4;
const DENSE_LINKS = 80;

export interface PlacedNode {
  id: string;
  kind: NodeKind;
  /** Full label for assistive technology and the readout. */
  label: string;
  /** Shortened label drawn on the canvas. */
  text: string;
  claimId: string | null;
  x: number;
  y: number;
  r: number;
  degree: number;
  labelSide: "left" | "right";
  labelVisible: boolean;
}

export interface PlacedLink {
  id: string;
  source: string;
  target: string;
  kind: NodeKind;
  strength: LinkStrength;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  mx: number;
  my: number;
  labelVisible: boolean;
}

export interface RingLayout {
  ringId: string;
  width: number;
  height: number;
  nodes: PlacedNode[];
  links: PlacedLink[];
  /** Nodes in the ring before the cap, and how many the cap left out. */
  totalNodes: number;
  hiddenNodes: number;
  /** Enough links that lines are drawn lighter, so crossings stay readable. */
  dense: boolean;
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  r: number;
  /** No links: without a stronger pull to the centre it would drift to the edge and shrink the whole drawing. */
  isolated: boolean;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  tier: LinkStrength;
}

interface Point {
  x: number;
  y: number;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function radiusOf(kind: NodeKind, scale: number): number {
  return (kind === "claim" ? 7.5 : 6.5) * scale;
}

/**
 * d3-force moves the objects it is given, so the mutation stays inside this function and callers
 * only ever see the copied result.
 */
function settle(nodes: SimNode[], links: SimLink[], scale: number, centre: Point): void {
  forceSimulation(nodes)
    .force(
      "link",
      forceLink<SimNode, SimLink>(links)
        .id((node) => node.id)
        .distance((link) => LINK_DISTANCE[link.tier] * scale)
        .strength(0.7),
    )
    .force("charge", forceManyBody<SimNode>().strength(-260 * scale).distanceMax(420))
    .force("collide", forceCollide<SimNode>().radius((node) => node.r + 6 * scale))
    .force("x", forceX<SimNode>(centre.x).strength((node) => (node.isolated ? 0.4 : 0.07)))
    .force("y", forceY<SimNode>(centre.y).strength((node) => (node.isolated ? 0.4 : 0.09)))
    .stop()
    .tick(LAYOUT_TICKS);
}

/** Uniformly scales and centres the settled points so every one lies inside the padded canvas. */
function fitToCanvas(points: readonly Point[], width: number, height: number, padX: number, padY: number): Point[] {
  if (points.length === 0) return [];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const factor = Math.min(
    MAX_UPSCALE,
    (width - 2 * padX) / Math.max(maxX - minX, 1),
    (height - 2 * padY) / Math.max(maxY - minY, 1),
  );
  const offsetX = (width - (maxX - minX) * factor) / 2 - minX * factor;
  const offsetY = (height - (maxY - minY) * factor) / 2 - minY * factor;
  return points.map((p) => ({ x: p.x * factor + offsetX, y: p.y * factor + offsetY }));
}

function byDegreeThenId(degree: ReadonlyMap<string, number>) {
  return (a: { id: string }, b: { id: string }): number =>
    (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function nodeLabelBox(node: PlacedNode, side: "left" | "right"): Box {
  const w = textWidth(node.text, LABEL_FONT_SIZE);
  const h = LABEL_FONT_SIZE + 2;
  const reach = node.r * MARK_REACH + 4;
  return { x: side === "right" ? node.x + reach : node.x - reach - w, y: node.y - h / 2, w, h };
}

function chooseSide(node: PlacedNode, width: number): "left" | "right" {
  const right = nodeLabelBox(node, "right");
  return right.x + right.w <= width ? "right" : "left";
}

/** Node labels first (claims before shared items), then edge labels, all kept only if they clear each other. */
function decideLabels(nodes: PlacedNode[], links: PlacedLink[], width: number, height: number) {
  const nodeFirst = [...nodes].sort((a, b) => Number(b.kind === "claim") - Number(a.kind === "claim"));
  const candidates: LabelCandidate[] = [
    ...nodeFirst.map((node) => ({ id: node.id, box: nodeLabelBox(node, node.labelSide), touches: [node.id] })),
    ...links.map((link) => ({
      id: link.id,
      box: {
        x: link.mx - (textWidth(link.kind, LABEL_FONT_SIZE) + 4) / 2,
        y: link.my - (LABEL_FONT_SIZE + 2) / 2,
        w: textWidth(link.kind, LABEL_FONT_SIZE) + 4,
        h: LABEL_FONT_SIZE + 2,
      },
      touches: [link.source, link.target],
    })),
  ];
  const obstacles: Obstacle[] = nodes.map((node) => {
    const reach = node.r * MARK_REACH;
    return { id: node.id, box: { x: node.x - reach, y: node.y - reach, w: reach * 2, h: reach * 2 } };
  });
  return chooseVisible(candidates, obstacles, { x: 0, y: 0, w: width, h: height });
}

function placeNodes(ordered: Graph["nodes"], points: readonly Point[], graph: Graph, scale: number, ring: Ring, width: number): PlacedNode[] {
  const degree = degreeMap(graph);
  const claimIds = new Set(ring.claimIds);
  return ordered.map((node, index) => {
    const placed: PlacedNode = {
      id: node.id,
      kind: node.kind,
      label: displayLabel(node),
      text: shortLabel(displayLabel(node)),
      claimId: claimIdOfNode(node, claimIds),
      x: points[index].x,
      y: points[index].y,
      r: radiusOf(node.kind, scale),
      degree: degree.get(node.id) ?? 0,
      labelSide: "right",
      labelVisible: false,
    };
    return { ...placed, labelSide: chooseSide(placed, width) };
  });
}

function placeLinks(graph: Graph, byId: ReadonlyMap<string, PlacedNode>): PlacedLink[] {
  return graph.links.flatMap((link) => {
    const from = byId.get(link.source);
    const to = byId.get(link.target);
    if (!from || !to) return [];
    return [
      {
        id: `${link.source}|${link.target}|${link.kind}`,
        source: link.source,
        target: link.target,
        kind: link.kind,
        strength: strengthOf(link.kind),
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        mx: (from.x + to.x) / 2,
        my: (from.y + to.y) / 2,
        labelVisible: false,
      },
    ];
  });
}

/**
 * Positions every node of a ring inside a width by height canvas. At most MAX_NODES nodes are
 * placed (the best-connected ones); `hiddenNodes` says how many were left out so the page can say so.
 */
export function layoutRing(ring: Ring, width: number, height: number): RingLayout {
  const full = cleanGraph(ring);
  const graph = capNodes(full);
  const scale = clamp(Math.min(width, height) / 360, 0.7, 1);
  const degree = degreeMap(graph);
  const ordered = [...graph.nodes].sort(byDegreeThenId(degree));
  const centre = { x: width / 2, y: height / 2 };
  const simNodes: SimNode[] = ordered.map((node, index) => {
    const spiral = 14 * scale * Math.sqrt(index + 0.5);
    return {
      id: node.id,
      r: radiusOf(node.kind, scale),
      isolated: (degree.get(node.id) ?? 0) === 0,
      x: centre.x + spiral * Math.cos(index * GOLDEN_ANGLE),
      y: centre.y + spiral * Math.sin(index * GOLDEN_ANGLE),
    };
  });
  const simLinks: SimLink[] = graph.links.map((link) => ({
    source: link.source,
    target: link.target,
    tier: strengthOf(link.kind),
  }));
  settle(simNodes, simLinks, scale, centre);
  const fitted = fitToCanvas(simNodes.map((n) => ({ x: n.x ?? 0, y: n.y ?? 0 })), width, height, 40 * scale, 26 * scale);
  const nodes = placeNodes(ordered, fitted, graph, scale, ring, width);
  const links = placeLinks(graph, new Map(nodes.map((node) => [node.id, node])));
  const visible = decideLabels(nodes, links, width, height);
  return {
    ringId: ring.id,
    width,
    height,
    nodes: nodes.map((node) => ({ ...node, labelVisible: visible.has(node.id) })),
    links: links.map((link) => ({ ...link, labelVisible: visible.has(link.id) })),
    totalNodes: full.nodes.length,
    hiddenNodes: full.nodes.length - graph.nodes.length,
    dense: links.length > DENSE_LINKS,
  };
}
