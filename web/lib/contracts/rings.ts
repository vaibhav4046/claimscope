import { z } from "zod";
import { NodeKind, Unit } from "./common";

export const RingNode = z.object({
  id: z.string(),
  kind: NodeKind,
  label: z.string(),
});
export type RingNode = z.infer<typeof RingNode>;

export const RingLink = z.object({
  source: z.string(),
  target: z.string(),
  /** Entity kind that connects the claim to the entity. */
  kind: NodeKind,
});
export type RingLink = z.infer<typeof RingLink>;

export const Ring = z.object({
  /** RING-0001 */
  id: z.string().regex(/^RING-\d{4}$/),
  claimIds: z.array(z.string()).min(2),
  size: z.number().int().min(2),
  totalClaimed: z.number().min(0),
  /** Ring-level risk, 0 to 1. */
  score: Unit,
  /** Number of shared entities of each kind that connect two or more claims. */
  linkSummary: z.record(z.string(), z.number().int()),
  /** True when the only links are weak (shared address or repairer), as with households. */
  weakLinksOnly: z.boolean(),
  nodes: z.array(RingNode),
  links: z.array(RingLink),
  /** Ground truth: share of claims in the ring that are injected fraud. */
  truthFraudShare: Unit,
});
export type Ring = z.infer<typeof Ring>;
