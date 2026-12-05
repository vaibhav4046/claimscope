/**
 * Builds Ring records from the planned membership. Entities are included as nodes only when
 * two or more member claims share them. Phone, email, bank and vehicle are strong links,
 * address is medium, repairer and solicitor are weak support only.
 */
import type { NodeKind, Ring } from "../../lib/contracts";
import { mean, pad, round } from "./rng";
import { RING_KEYS, type CaseBase, type RingKey } from "./types";

type Reader = (c: CaseBase) => string | null;

const ENTITY_KINDS: readonly (readonly [NodeKind, Reader])[] = [
  ["phone", (c) => c.claimant.phoneId],
  ["email", (c) => c.claimant.emailId],
  ["bank", (c) => c.claimant.bankId],
  ["vehicle", (c) => c.vehicle.id],
  ["address", (c) => c.claimant.addressId],
  ["repairer", (c) => c.repairer?.id ?? null],
  ["solicitor", (c) => c.solicitor?.id ?? null],
];

const STRONG: readonly NodeKind[] = ["phone", "email", "bank", "vehicle"];

function buildRing(index: number, members: readonly CaseBase[], probability: ReadonlyMap<string, number>): Ring {
  const nodes: Ring["nodes"] = members.map((c) => ({ id: c.id, kind: "claim", label: c.id }));
  const links: Ring["links"] = [];
  const linkSummary: Record<string, number> = {};
  for (const [kind, read] of ENTITY_KINDS) {
    const groups = new Map<string, string[]>();
    for (const c of members) {
      const value = read(c);
      if (value !== null) groups.set(value, [...(groups.get(value) ?? []), c.id]);
    }
    for (const [value, claimIds] of groups) {
      if (claimIds.length < 2) continue;
      linkSummary[kind] = (linkSummary[kind] ?? 0) + 1;
      nodes.push({ id: `${kind}:${value}`, kind, label: `${kind} ${value}` });
      for (const source of claimIds) links.push({ source, target: `${kind}:${value}`, kind });
    }
  }
  const fraud = members.filter((c) => c.truth.isFraud).length;
  return {
    id: `RING-${pad(index + 1, 4)}`,
    claimIds: members.map((c) => c.id),
    size: members.length,
    totalClaimed: members.reduce((sum, c) => sum + c.amountClaimed, 0),
    score: round(mean(members.map((c) => probability.get(c.id) ?? 0)), 4),
    linkSummary,
    weakLinksOnly: !STRONG.some((kind) => (linkSummary[kind] ?? 0) > 0),
    nodes,
    links,
    truthFraudShare: round(fraud / members.length, 4),
  };
}

export function buildRings(
  cases: readonly CaseBase[],
  ringOf: ReadonlyMap<string, RingKey>,
  probability: ReadonlyMap<string, number>,
): Ring[] {
  return RING_KEYS.map((key, index) =>
    buildRing(index, cases.filter((c) => ringOf.get(c.id) === key), probability),
  );
}

export function ringIdFor(key: RingKey): string {
  return `RING-${pad(RING_KEYS.indexOf(key) + 1, 4)}`;
}
