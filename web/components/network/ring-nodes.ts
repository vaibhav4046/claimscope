import type { Ring, RingLink, RingNode } from "@/lib/contracts/rings";

/** A ring may hold more nodes than a graph can show. Past this the largest-degree nodes are kept. */
export const MAX_NODES = 120;

/**
 * Entity labels arrive prefixed with their kind ("phone PH-0064"). The kind is already drawn as a
 * shape and named in the legend, so the prefix is dropped for display.
 */
export function displayLabel(node: Pick<RingNode, "kind" | "label">): string {
  const prefix = `${node.kind} `;
  return node.label.toLowerCase().startsWith(prefix) ? node.label.slice(prefix.length) : node.label;
}

export function shortLabel(text: string, max = 18): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}

/**
 * The claim id behind a claim node, or null. A node only counts when its id or label is a member
 * of the ring, so the interface never links to a case page the data does not vouch for.
 */
export function claimIdOfNode(node: Pick<RingNode, "id" | "kind" | "label">, claimIds: ReadonlySet<string>): string | null {
  if (node.kind !== "claim") return null;
  if (claimIds.has(node.id)) return node.id;
  if (claimIds.has(node.label)) return node.label;
  return null;
}

export interface Graph {
  nodes: RingNode[];
  links: RingLink[];
}

/**
 * Drops what a force layout cannot take: repeated node ids, links that point at a missing node,
 * self links and repeated links. The ring contract does not promise any of these cannot happen.
 */
export function cleanGraph(ring: Pick<Ring, "nodes" | "links">): Graph {
  const seen = new Set<string>();
  const nodes = ring.nodes.filter((node) => (seen.has(node.id) ? false : (seen.add(node.id), true)));
  const linkKeys = new Set<string>();
  const links = ring.links.filter((link) => {
    const key = `${link.source}|${link.target}|${link.kind}`;
    const usable = seen.has(link.source) && seen.has(link.target) && link.source !== link.target && !linkKeys.has(key);
    if (usable) linkKeys.add(key);
    return usable;
  });
  return { nodes, links };
}

export function degreeMap(graph: Graph): Map<string, number> {
  const degree = new Map(graph.nodes.map((node) => [node.id, 0]));
  for (const link of graph.links) {
    degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
    degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
  }
  return degree;
}

/** Keeps the `max` best-connected nodes (ties broken by id so the cut is stable) and the links among them. */
export function capNodes(graph: Graph, max = MAX_NODES): Graph {
  if (graph.nodes.length <= max) return graph;
  const degree = degreeMap(graph);
  const kept = new Set(
    [...graph.nodes]
      .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.id.localeCompare(b.id))
      .slice(0, max)
      .map((node) => node.id),
  );
  return {
    nodes: graph.nodes.filter((node) => kept.has(node.id)),
    links: graph.links.filter((link) => kept.has(link.source) && kept.has(link.target)),
  };
}
