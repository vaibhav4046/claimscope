import { NODE_KINDS, type NodeKind } from "@/lib/contracts/common";

/**
 * How much weight a shared item carries as evidence of a ring. Phone, email, bank and vehicle are
 * strong, address is medium, repairer and solicitor are weak and only ever support. Claimant is
 * not named in the ring spec: one identity behind two claims is a lead, so it sits in the middle.
 * "claim" is never a link kind; it maps to weak so a stray value can never inflate a ring.
 */
export type LinkStrength = "strong" | "medium" | "weak";

export const STRENGTH_ORDER: readonly LinkStrength[] = ["strong", "medium", "weak"];

const STRENGTH_OF_KIND: Record<NodeKind, LinkStrength> = {
  phone: "strong",
  email: "strong",
  bank: "strong",
  vehicle: "strong",
  address: "medium",
  claimant: "medium",
  repairer: "weak",
  solicitor: "weak",
  claim: "weak",
};

/** Display order inside a strength tier, so ties and lists read the same everywhere. */
const KIND_ORDER: readonly NodeKind[] = [
  "phone",
  "email",
  "bank",
  "vehicle",
  "address",
  "claimant",
  "repairer",
  "solicitor",
  "claim",
];

export const KIND_NAME: Record<NodeKind, string> = {
  claim: "Claim",
  claimant: "Claimant",
  address: "Address",
  phone: "Phone",
  email: "Email",
  bank: "Bank account",
  vehicle: "Vehicle",
  repairer: "Repairer",
  solicitor: "Solicitor",
};

export const STRENGTH_COPY: Record<LinkStrength, { title: string; style: string; covers: string }> = {
  strong: { title: "Strong", style: "Solid, thick", covers: "Shared phone, email, bank account or vehicle" },
  medium: { title: "Medium", style: "Solid, thin", covers: "Shared address" },
  weak: { title: "Weak", style: "Dashed", covers: "Shared repairer or solicitor, support only" },
};

/** Kinds in the order they are listed everywhere: strongest tier first. */
export function sortKinds(kinds: Iterable<NodeKind>): NodeKind[] {
  const wanted = new Set(kinds);
  return KIND_ORDER.filter((kind) => wanted.has(kind));
}

export function isNodeKind(value: string): value is NodeKind {
  return (NODE_KINDS as readonly string[]).includes(value);
}

export function strengthOf(kind: NodeKind): LinkStrength {
  return STRENGTH_OF_KIND[kind];
}

export interface SummaryItem {
  kind: NodeKind;
  name: string;
  count: number;
}

export interface SummaryGroup {
  strength: LinkStrength;
  items: SummaryItem[];
  total: number;
}

/**
 * Splits a ring's linkSummary (shared entities per kind) into strength tiers. Keys that are not a
 * known kind and counts that are not positive are dropped, because the summary arrives as a loose
 * string record and a table of nonsense is worse than a short table.
 */
export function groupLinkSummary(summary: Readonly<Record<string, number>>): SummaryGroup[] {
  return STRENGTH_ORDER.map((strength) => {
    const items = KIND_ORDER.filter((kind) => strengthOf(kind) === strength)
      .map((kind) => ({ kind, name: KIND_NAME[kind], count: summary[kind] ?? 0 }))
      .filter((item) => item.count > 0);
    return { strength, items, total: items.reduce((sum, item) => sum + item.count, 0) };
  });
}

/** The kind that most strongly ties the ring together: top tier first, then most shared items. */
export function strongestKind(summary: Readonly<Record<string, number>>): NodeKind | null {
  for (const group of groupLinkSummary(summary)) {
    if (group.items.length === 0) continue;
    const best = group.items.reduce((top, item) => (item.count > top.count ? item : top));
    return best.kind;
  }
  return null;
}

/** Compact text for a table cell, strongest tier first: "2 phone, 1 bank, 1 address". */
export function summariseLinks(summary: Readonly<Record<string, number>>): string {
  const parts = groupLinkSummary(summary).flatMap((group) =>
    group.items.map((item) => `${item.count} ${item.name.toLowerCase()}`),
  );
  return parts.length > 0 ? parts.join(", ") : "none";
}
