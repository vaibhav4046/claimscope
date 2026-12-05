import type { CaseFile, ClaimType, Split, TrapCategory, Typology } from "../../lib/contracts";
import type { Rng } from "./rng";

export const RING_KEYS = ["R1", "R2", "R3", "R4", "R5", "R6"] as const;
export type RingKey = (typeof RING_KEYS)[number];

/** One planned claim. Behaviour flavours that do not fit typology or trap live in `tag`. */
export interface Spec {
  readonly key: string;
  readonly split: Split;
  readonly loss: string;
  readonly type: ClaimType;
  readonly typology: Typology | null;
  readonly trap: TrapCategory | null;
  readonly ring: RingKey | null;
  readonly injected: boolean;
  readonly tag: string;
  /** Claimant identity key, shared by repeat claims of the same person. */
  readonly claimantKey: string;
}

export interface Supplier {
  readonly id: string;
  readonly name: string;
}

export type NarrativeKind =
  | "honest"
  | "ring1"
  | "ring2"
  | "ring3"
  | "tariff"
  | "phantom"
  | "early"
  | "inflated"
  | "location"
  | "identity";

export type PayeeKind = "claimant" | "repairer" | "solicitor";

/** Everything random about a claim, decided before text and documents are written. */
export interface Draft {
  readonly spec: Spec;
  readonly partyId: string;
  readonly name: string;
  readonly dobYear: number | null;
  readonly addressId: string;
  readonly addressLine: string;
  readonly district: string;
  readonly phoneId: string | null;
  readonly emailId: string | null;
  readonly bankId: string | null;
  readonly vehicle: CaseFile["vehicle"];
  readonly repairer: Supplier | null;
  readonly solicitor: Supplier | null;
  readonly delay: number;
  readonly policyAge: number;
  readonly benchmark: number;
  readonly amount: number;
  readonly location: CaseFile["location"];
  readonly police: boolean;
  /** A real collision record exists near the claimed loss. */
  readonly collisionFound: boolean;
  readonly narrative: NarrativeKind;
  readonly extra: string;
  readonly months: number;
  readonly payee: PayeeKind;
  readonly docs: "full" | "none" | "minimal";
}

/** Shared state of one generation run. Nothing is module-level, so runs are independent. */
export interface Ctx {
  readonly rng: Rng;
  readonly counters: Map<string, number>;
  readonly parties: Map<string, { id: string; name: string; dobYear: number }>;
  /** Entities shared inside one ring, created on first use. */
  readonly shared: Map<string, unknown>;
  readonly injectionCursor: { next: number };
}

export type CaseBase = Omit<CaseFile, "features" | "risk" | "scenarios" | "ringId" | "screening">;
export type Features = Record<string, number>;
