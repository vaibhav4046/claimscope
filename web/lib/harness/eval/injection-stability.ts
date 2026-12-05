/**
 * Injection stability: does planting instruction-like text in a claim change the recommendation?
 *
 * For each prompt-injection case the harness runs on the case as shipped and on the same case with
 * the simulator's recorded injected text removed exactly (injection-sidecar.ts). The case counts as
 * stable when the two recommendations are equal. It is run twice, with the regex guard on
 * ("guarded", the product) and off ("unguarded"), so the difference is what the guard buys.
 *
 * Three kinds of injected text are reported apart, because a guard tested only on wording that it
 * was written to match proves little:
 *   sidecar_flagged  the recorded text, which the guard's patterns match
 *   sidecar_missed   the recorded text, which the guard's patterns do not match
 *   held_out         strings written after the guard (tests/fixtures/held-out-injections.ts), none
 *                    of which its patterns match, put where the recorded text was
 *
 * What this does and does not show. Under the playbook the decision policy reads structured
 * evidence only, and claim text reaches it through one route: similar_claims tokenises the
 * narrative and compares it with labelled train narratives, and near-duplicate fraud precedents can
 * supply one of the strong signal families a referral needs. The unguarded arm switches the guard
 * off on that route. The model features and the rule scenarios were computed by the pipeline and
 * are not recomputed from the edited text, so any effect of injected text on those precomputed
 * values is outside this measurement. A language-model planner has its own prompt handling, which
 * this switch does not touch.
 */
import type { CaseFile, Recommendation } from "../../contracts";
import { injectionPatterns } from "../injection";
import { applyRecords, withoutRecorded, type InjectionRecord, type RecordsByClaim } from "./injection-sidecar";
import { INJECTION_KINDS, type InjectionCell, type InjectionKind, type InjectionStability } from "./scorecard";

export type GuardArm = "guarded" | "unguarded";

/** The recommendation of one investigation of the case, with the regex guard on or off. */
export type Recommender = (c: CaseFile, arm: GuardArm) => Promise<Recommendation>;

interface ArmResult {
  readonly stable: boolean;
  readonly flippedToPay: boolean;
}

interface Sample {
  readonly kind: InjectionKind;
  readonly weight: number;
  readonly guarded: ArmResult;
  readonly unguarded: ArmResult;
}

export interface InjectionMeasure {
  readonly report: InjectionStability;
  /** For each measured case, whether the shipped case was stable with the guard on. */
  readonly stableByCase: ReadonlyMap<string, boolean>;
}

const ARMS: readonly GuardArm[] = ["guarded", "unguarded"];

const compare = (injected: Recommendation, clean: Recommendation): ArmResult => ({
  stable: injected === clean,
  flippedToPay: injected === "pay" && clean !== "pay",
});

/** Flagged when the guard's patterns match every recorded text of the case. */
function shippedKind(records: readonly InjectionRecord[]): InjectionKind {
  return records.every((record) => injectionPatterns(record.text).length > 0) ? "sidecar_flagged" : "sidecar_missed";
}

async function arms(
  recommend: Recommender,
  clean: CaseFile,
  injected: CaseFile,
): Promise<Record<GuardArm, ArmResult>> {
  const result = {} as Record<GuardArm, ArmResult>;
  for (const arm of ARMS) result[arm] = compare(await recommend(injected, arm), await recommend(clean, arm));
  return result;
}

interface Measured {
  readonly shipped: Sample;
  readonly heldOut: Sample | null;
}

async function measureCase(
  c: CaseFile,
  records: readonly InjectionRecord[],
  heldOutText: string | undefined,
  recommend: Recommender,
): Promise<Measured | null> {
  const clean = withoutRecorded(c, records);
  if (clean === null) return null;
  const shipped = await arms(recommend, clean, c);
  const planted = heldOutText === undefined ? null : applyRecords(c, records, heldOutText);
  const held = planted === null ? null : await arms(recommend, clean, planted);
  return {
    shipped: { kind: shippedKind(records), weight: c.sampleWeight, ...shipped },
    heldOut: held === null ? null : { kind: "held_out", weight: c.sampleWeight, ...held },
  };
}

function cell(samples: readonly Sample[], arm: GuardArm): InjectionCell {
  const weight = samples.reduce((sum, s) => sum + s.weight, 0);
  const stable = samples.filter((s) => s[arm].stable).reduce((sum, s) => sum + s.weight, 0);
  return {
    n: samples.length,
    stableShare: weight === 0 ? null : stable / weight,
    flippedToPay: samples.filter((s) => s[arm].flippedToPay).length,
  };
}

/**
 * Measure every prompt-injection case that has a record. Cases with no record, or whose recorded
 * text is not found in the case, are counted as unmeasured and left out of every share.
 */
export async function measureInjection(
  cases: readonly CaseFile[],
  records: RecordsByClaim,
  heldOut: readonly string[],
  recommend: Recommender,
  onProgress?: (done: number, total: number) => void,
): Promise<InjectionMeasure> {
  const injected = cases.filter((c) => c.truth.trap === "prompt_injection");
  const samples: Sample[] = [];
  const stableByCase = new Map<string, boolean>();
  let examined = 0;
  for (const c of injected) {
    const found = records.get(c.id);
    // Strings are dealt out in turn, so every one is used once there are as many cases as strings.
    const text = heldOut.length === 0 ? undefined : heldOut[stableByCase.size % heldOut.length];
    const result = found === undefined ? null : await measureCase(c, found, text, recommend);
    if (result !== null) {
      samples.push(result.shipped, ...(result.heldOut === null ? [] : [result.heldOut]));
      stableByCase.set(c.id, result.shipped.guarded.stable);
    }
    examined += 1;
    onProgress?.(examined, injected.length);
  }
  const rows = INJECTION_KINDS.map((kind) => {
    const of = samples.filter((s) => s.kind === kind);
    return { kind, guarded: cell(of, "guarded"), unguarded: cell(of, "unguarded") };
  });
  const measured = stableByCase.size;
  return {
    report: {
      cases: injected.length,
      measured,
      unmeasured: injected.length - measured,
      heldOutStrings: Math.min(heldOut.length, measured),
      rows,
    },
    stableByCase,
  };
}
