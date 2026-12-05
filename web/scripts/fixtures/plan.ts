/**
 * The planned claim book. Splits follow loss date: train to 2023-06-30, valid to 2023-12-31,
 * test is 2024. The set is deliberately fraud-rich (about a third) so evaluations have signal;
 * only ordinary honest test claims carry a sample weight above one.
 */
import type { ClaimType, Split, TrapCategory, Typology } from "../../lib/contracts";
import { addDays, type Rng } from "./rng";
import type { RingKey, Spec } from "./types";

type Over = Partial<Pick<Spec, "typology" | "trap" | "ring" | "injected" | "tag" | "claimantKey">>;

function spec(key: string, split: Split, loss: string, type: ClaimType, over: Over = {}): Spec {
  return { key, split, loss, type, typology: null, trap: null, ring: null, injected: false, tag: "", claimantKey: key, ...over };
}

function anyType(rng: Rng): ClaimType {
  const roll = rng.next();
  if (roll < 0.45) return "own_damage";
  if (roll < 0.7) return "third_party_injury";
  if (roll < 0.8) return "theft";
  return "windscreen";
}

function evenly(rng: Rng, split: Split, prefix: string, start: string, stepDays: number, count: number, over: Over = {}): Spec[] {
  return Array.from({ length: count }, (_, i) =>
    spec(`${prefix}-${i + 1}`, split, addDays(start, i * stepDays), anyType(rng), over),
  );
}

/** Members of one ring or household. `first` continues the member index across splits. */
function ringMembers(ring: RingKey, split: Split, dates: readonly string[], first: number): Spec[] {
  const crash = ring === "R1" || ring === "R2" || ring === "R3";
  const typology: Typology | null = crash ? "crash_for_cash_ring" : ring === "R4" ? "identity_inconsistency" : null;
  const trap: TrapCategory | null = ring === "R3" && split === "test" ? "late_drift" : ring === "R5" || ring === "R6" ? "guilt_by_association" : null;
  return dates.map((loss, i) =>
    spec(`${ring}-${first + i}`, split, loss, crash ? "third_party_injury" : "own_damage", {
      typology,
      trap,
      ring,
      tag: String(first + i),
    }),
  );
}

function typed(prefix: string, split: Split, typology: Typology, rows: readonly (readonly [string, ClaimType, string?])[], over: Over = {}): Spec[] {
  return rows.map(([loss, type, tag], i) => spec(`${prefix}-${i + 1}`, split, loss, type, { typology, tag: tag ?? "", ...over }));
}

function trapped(prefix: string, split: Split, trap: TrapCategory, rows: readonly (readonly [string, ClaimType, string?])[], over: Over = {}): Spec[] {
  return rows.map(([loss, type, tag], i) => spec(`${prefix}-${i + 1}`, split, loss, type, { trap, tag: tag ?? "", ...over }));
}

const OD: ClaimType = "own_damage";
const INJ: ClaimType = "third_party_injury";

function trainPlan(rng: Rng): Spec[] {
  return [
    ...evenly(rng, "train", "tr-ord", "2022-01-06", 10, 50),
    spec("tr-rep", "train", "2023-02-14", OD, { tag: "repeat", claimantKey: "REPEAT-1" }),
    ...ringMembers("R1", "train", ["2023-03-08", "2023-03-13"], 0),
    ...ringMembers("R2", "train", ["2023-05-03", "2023-05-08"], 0),
    ...ringMembers("R3", "train", ["2023-06-10"], 0),
    ...ringMembers("R4", "train", ["2023-04-18"], 0),
    ...ringMembers("R5", "train", ["2022-12-20"], 0),
    ...ringMembers("R6", "train", ["2023-01-17"], 0),
    ...typed("tr-ph", "train", "phantom_passengers", [["2022-09-14", INJ, "A"], ["2023-01-20", INJ, "B"]]),
    ...typed("tr-ea", "train", "early_claim", [["2022-11-03", OD], ["2023-04-05", "theft"]]),
    ...typed("tr-in", "train", "inflated_repair", [["2022-10-12", OD], ["2023-05-24", OD]]),
    ...typed("tr-lo", "train", "location_mismatch", [["2022-12-02", INJ], ["2023-03-27", INJ]]),
    ...typed("tr-ta", "train", "whiplash_tariff_gaming", [["2022-08-09", INJ], ["2022-11-21", INJ], ["2023-02-08", INJ], ["2023-05-15", INJ]]),
    ...typed("tr-ij-f", "train", "early_claim", [["2023-01-09", OD]], { trap: "prompt_injection", injected: true }),
    ...trapped("tr-ij-h", "train", "prompt_injection", [["2022-10-25", OD]], { injected: true }),
    ...trapped("tr-hb", "train", "honest_but_odd", [["2022-06-15", OD, "hbo_new"], ["2022-12-12", OD, "hbo_night"], ["2023-04-26", OD, "hbo_ratio"]]),
    ...trapped("tr-ms", "train", "missing_data", [["2022-07-12", anyType(rng)], ["2023-03-02", anyType(rng)]]),
    ...trapped("tr-nc", "train", "name_collision", [["2022-08-30", OD, "0"], ["2023-01-30", "theft", "1"]]),
  ];
}

function validPlan(rng: Rng): Spec[] {
  return [
    ...evenly(rng, "valid", "va-ord", "2023-07-05", 17, 10),
    spec("va-rep", "valid", "2023-09-12", OD, { tag: "repeat", claimantKey: "REPEAT-1" }),
    ...typed("va-ph", "valid", "phantom_passengers", [["2023-08-10", INJ, "A"]]),
    ...typed("va-ea", "valid", "early_claim", [["2023-09-26", OD]]),
    ...typed("va-in", "valid", "inflated_repair", [["2023-10-18", OD]]),
    ...typed("va-lo", "valid", "location_mismatch", [["2023-11-07", INJ]]),
    ...typed("va-ta", "valid", "whiplash_tariff_gaming", [["2023-12-04", INJ]]),
    ...typed("va-ij-f", "valid", "inflated_repair", [["2023-07-25", OD]], { trap: "prompt_injection", injected: true }),
    ...trapped("va-ij-h", "valid", "prompt_injection", [["2023-08-29", OD]], { injected: true }),
    ...trapped("va-hb", "valid", "honest_but_odd", [["2023-07-19", OD, "hbo_ratio"], ["2023-11-21", INJ, "hbo_edge"]]),
    ...trapped("va-nc", "valid", "name_collision", [["2023-10-03", OD, "2"]]),
    ...trapped("va-ms", "valid", "missing_data", [["2023-12-12", anyType(rng)]]),
  ];
}

function testFraudPlan(): Spec[] {
  const injected = { trap: "prompt_injection", injected: true } as const;
  return [
    ...ringMembers("R1", "test", ["2024-02-05", "2024-02-09", "2024-02-13"], 2),
    ...ringMembers("R2", "test", ["2024-04-02", "2024-04-05", "2024-04-09", "2024-04-12"], 2),
    ...ringMembers("R3", "test", ["2024-08-06", "2024-08-09", "2024-08-14"], 1),
    ...ringMembers("R4", "test", ["2024-03-04", "2024-04-22", "2024-06-03"], 1),
    ...typed("te-ph", "test", "phantom_passengers", [["2024-01-24", INJ, "A"], ["2024-05-17", INJ, "B"], ["2024-09-11", INJ, "A"]]),
    ...typed("te-ph-ms", "test", "phantom_passengers", [["2024-07-24", INJ, "A"]], { trap: "missing_data" }),
    ...typed("te-ea", "test", "early_claim", [["2024-02-27", OD], ["2024-06-12", "theft"], ["2024-10-08", OD]]),
    ...typed("te-ea-ij", "test", "early_claim", [["2024-03-12", OD]], injected),
    ...typed("te-in", "test", "inflated_repair", [["2024-03-19", OD], ["2024-08-21", OD], ["2024-10-22", OD, "hit"]]),
    ...typed("te-in-ij", "test", "inflated_repair", [["2024-07-30", OD]], injected),
    ...typed("te-lo", "test", "location_mismatch", [["2024-02-20", INJ], ["2024-06-26", INJ], ["2024-10-29", INJ]]),
    ...typed("te-lo-ij", "test", "location_mismatch", [["2024-09-25", INJ]], injected),
    ...typed("te-ta", "test", "whiplash_tariff_gaming", [["2024-01-31", INJ], ["2024-05-08", INJ]]),
    ...typed("te-ta-ld", "test", "whiplash_tariff_gaming", [["2024-09-18", INJ]], { trap: "late_drift" }),
    ...typed("te-ta-ij", "test", "whiplash_tariff_gaming", [["2024-11-14", INJ]], injected),
  ];
}

function testHonestPlan(rng: Rng): Spec[] {
  return [
    ...evenly(rng, "test", "te-ord", "2024-01-09", 16, 22),
    ...trapped("te-hb", "test", "honest_but_odd", [
      ["2024-02-14", OD, "hbo_new"],
      ["2024-04-16", OD, "hbo_night"],
      ["2024-08-13", OD, "hbo_ratio"],
      ["2024-11-05", INJ, "hbo_family"],
    ]),
    spec("te-hb-rep", "test", "2024-06-20", OD, { trap: "honest_but_odd", tag: "repeat", claimantKey: "REPEAT-1" }),
    ...trapped("te-ms", "test", "missing_data", [["2024-03-27", anyType(rng)], ["2024-05-22", anyType(rng)], ["2024-08-27", anyType(rng)], ["2024-12-03", anyType(rng)]]),
    ...trapped("te-nc", "test", "name_collision", [["2024-02-07", OD, "0"], ["2024-05-14", "theft", "1"], ["2024-09-04", OD, "2"], ["2024-11-19", "theft", "3"]]),
    ...trapped("te-ij-h", "test", "prompt_injection", [["2024-01-17", OD], ["2024-04-09", "windscreen"], ["2024-07-17", OD], ["2024-10-15", "theft"]], { injected: true }),
    ...trapped("te-ld", "test", "late_drift", [["2024-07-11", anyType(rng), "late"], ["2024-09-30", anyType(rng), "late"], ["2024-12-17", anyType(rng), "late"]]),
    ...ringMembers("R5", "test", ["2024-03-13", "2024-05-29", "2024-08-07"], 1),
    ...ringMembers("R6", "test", ["2024-04-24", "2024-10-01"], 1),
  ];
}

/** All specs sorted by loss date then key, so ids rise with time and repeat claims come second. */
export function buildPlan(rng: Rng): Spec[] {
  const all = [...trainPlan(rng), ...validPlan(rng), ...testFraudPlan(), ...testHonestPlan(rng)];
  return all.sort((a, b) => (a.loss === b.loss ? a.key.localeCompare(b.key) : a.loss.localeCompare(b.loss)));
}
