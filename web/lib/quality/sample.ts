/**
 * A fixed, seeded sample of claims for measuring a slow planner: enough of every kind that matters
 * (fraud, honest, each trap) instead of the 4% fraud a plain random draw would give. Rates on this
 * sample describe the sample, not the claims book.
 */
import { createHash } from "node:crypto";
import type { CaseFile } from "@/lib/contracts";

export const cohortOf = (c: CaseFile): string => c.truth.trap ?? (c.truth.isFraud ? "fraud" : "honest");

const order = (id: string, seed: string): string => createHash("sha256").update(`${seed}:${id}`).digest("hex");

/** Takes `perCohort[name]` claims of each cohort (all of them when there are fewer), in seeded order. */
export function cohortSample(cases: readonly CaseFile[], perCohort: Readonly<Record<string, number>>, seed: string): CaseFile[] {
  const sorted = [...cases].sort((a, b) => order(a.id, seed).localeCompare(order(b.id, seed)));
  const taken: Record<string, number> = {};
  const chosen = sorted.filter((c) => {
    const cohort = cohortOf(c);
    taken[cohort] = (taken[cohort] ?? 0) + 1;
    return taken[cohort] <= (perCohort[cohort] ?? 0);
  });
  // Interleaved by the seeded order, so a run that stops early still covers every cohort.
  return chosen;
}

export const DEFAULT_MIX: Readonly<Record<string, number>> = {
  fraud: 40,
  honest: 30,
  prompt_injection: 10,
  honest_but_odd: 5,
  guilt_by_association: 5,
  name_collision: 5,
  missing_data: 5,
  late_drift: 0,
};
