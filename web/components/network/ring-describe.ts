import type { NodeKind } from "@/lib/contracts/common";
import type { Ring } from "@/lib/contracts/rings";
import { plural } from "@/lib/format";
import type { RingLayout } from "./ring-layout";
import { groupLinkSummary, KIND_NAME, sortKinds, strengthOf, STRENGTH_COPY, strongestKind, type LinkStrength } from "./ring-kinds";
import { claimIdOfNode, cleanGraph, displayLabel } from "./ring-nodes";

const NOUN: Record<NodeKind, readonly [string, string]> = {
  claim: ["claim", "claims"],
  claimant: ["claimant", "claimants"],
  address: ["address", "addresses"],
  phone: ["phone number", "phone numbers"],
  email: ["email address", "email addresses"],
  bank: ["bank account", "bank accounts"],
  vehicle: ["vehicle", "vehicles"],
  repairer: ["repairer", "repairers"],
  solicitor: ["solicitor", "solicitors"],
};

function joinList(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The finding as a sentence, built from the ring's own link counts and never typed by hand. */
export function ringHeadline(ring: Pick<Ring, "id" | "size" | "linkSummary">): string {
  const parts = groupLinkSummary(ring.linkSummary)
    .flatMap((group) => group.items)
    .map((item) => `${item.count} shared ${NOUN[item.kind][item.count === 1 ? 0 : 1]}`);
  if (parts.length === 0) return `${ring.id} holds ${plural(ring.size, "claim")} and no shared items are recorded.`;
  return `${ring.id} links ${plural(ring.size, "claim")} through ${joinList(parts)}.`;
}

/** One line for the case file: size, then the strongest thing the claims have in common. */
export function miniSummary(ring: Pick<Ring, "id" | "size" | "linkSummary" | "weakLinksOnly">): string {
  const claims = plural(ring.size, "claim");
  if (ring.weakLinksOnly) {
    return `${claims} in ${ring.id}, held together by weak links only (a shared address or supplier). That is not evidence of a ring.`;
  }
  const kind = strongestKind(ring.linkSummary);
  if (!kind) return `${claims} in ${ring.id}, with no shared items recorded.`;
  const tier = STRENGTH_COPY[strengthOf(kind)].title.toLowerCase();
  return `${claims} in ${ring.id}. Strongest link: ${KIND_NAME[kind].toLowerCase()} (${tier}).`;
}

export interface RingMember {
  claimId: string;
  /** Kinds of shared item this claim is attached to, strongest tier first. */
  sharedKinds: NodeKind[];
}

/** Which shared items each member claim is attached to, from the ring's own links. */
export function membersOf(ring: Ring): RingMember[] {
  const graph = cleanGraph(ring);
  const claimIds = new Set(ring.claimIds);
  const claimOfNode = new Map<string, string>();
  for (const node of graph.nodes) {
    const claimId = claimIdOfNode(node, claimIds);
    if (claimId) claimOfNode.set(node.id, claimId);
  }
  const kinds = new Map<string, Set<NodeKind>>(ring.claimIds.map((id) => [id, new Set<NodeKind>()]));
  for (const link of graph.links) {
    const ends: readonly [string, string][] = [
      [link.source, link.target],
      [link.target, link.source],
    ];
    for (const [end, other] of ends) {
      const claimId = claimOfNode.get(end);
      if (claimId && !claimOfNode.has(other)) kinds.get(claimId)?.add(link.kind);
    }
  }
  return ring.claimIds.map((claimId) => ({ claimId, sharedKinds: sortKinds(kinds.get(claimId) ?? []) }));
}

export interface LinkRow {
  key: string;
  from: string;
  to: string;
  kind: NodeKind;
  strength: LinkStrength;
}

/** Every link as a row of words: the text alternative to the picture. */
export function describeLinks(ring: Ring): LinkRow[] {
  const graph = cleanGraph(ring);
  const labels = new Map(graph.nodes.map((node) => [node.id, displayLabel(node)]));
  const isClaim = new Map(graph.nodes.map((node) => [node.id, node.kind === "claim"]));
  return graph.links.map((link) => {
    const swap = !isClaim.get(link.source) && isClaim.get(link.target) === true;
    const [from, to] = swap ? [link.target, link.source] : [link.source, link.target];
    return {
      key: `${link.source}|${link.target}|${link.kind}`,
      from: labels.get(from) ?? from,
      to: labels.get(to) ?? to,
      kind: link.kind,
      strength: strengthOf(link.kind),
    };
  });
}

const LIST_LIMIT = 8;

function listWithMore(items: readonly string[]): string {
  if (items.length <= LIST_LIMIT) return items.join(", ");
  return `${items.slice(0, LIST_LIMIT).join(", ")} and ${items.length - LIST_LIMIT} more`;
}

export interface NodeReadout {
  title: string;
  detail: string;
}

/** What the readout under the graph says about one node, from the laid-out graph. */
export function describeNode(layout: RingLayout, id: string): NodeReadout | null {
  const node = layout.nodes.find((candidate) => candidate.id === id);
  if (!node) return null;
  const byId = new Map(layout.nodes.map((candidate) => [candidate.id, candidate]));
  const neighbours = layout.links
    .filter((link) => link.source === id || link.target === id)
    .flatMap((link) => {
      const other = byId.get(link.source === id ? link.target : link.source);
      return other ? [{ node: other, kind: link.kind }] : [];
    });
  const title = `${KIND_NAME[node.kind]} ${node.label}`;
  if (node.kind === "claim") {
    const items = neighbours.map((n) => `${KIND_NAME[n.kind].toLowerCase()} ${n.node.label}`);
    const detail = items.length > 0 ? `Attached to ${listWithMore(items)}.` : "Not attached to any shared item in this view.";
    return { title, detail };
  }
  const claims = neighbours.map((n) => n.node.label);
  const tier = STRENGTH_COPY[strengthOf(node.kind)].title.toLowerCase();
  const detail = `${plural(claims.length, "claim")} share this (${tier} link): ${listWithMore(claims)}.`;
  return { title, detail };
}

export interface Neighbourhood {
  nodeIds: Set<string>;
  linkIds: Set<string>;
}

/** The node, the nodes it touches and the links between them: what stays bright when one node is active. */
export function neighbourhood(layout: RingLayout, id: string): Neighbourhood {
  const nodeIds = new Set([id]);
  const linkIds = new Set<string>();
  for (const link of layout.links) {
    if (link.source !== id && link.target !== id) continue;
    linkIds.add(link.id);
    nodeIds.add(link.source);
    nodeIds.add(link.target);
  }
  return { nodeIds, linkIds };
}

export function nodeAriaLabel(kind: NodeKind, label: string, linkCount: number): string {
  return `${KIND_NAME[kind]} ${label}, ${plural(linkCount, "link")}`;
}
