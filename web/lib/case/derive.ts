import type { CaseFile, Stats19Summary } from "@/lib/contracts";
import { injectionPatterns } from "@/lib/harness/injection";

const MS_PER_DAY = 86_400_000;

/** Whole days from one ISO date to another, in UTC so the answer never depends on the viewer's zone. */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / MS_PER_DAY);
}

export interface ClaimTiming {
  /** Days from policy inception to the loss. Small values are the early-claim signal. */
  policyAgeAtLossDays: number;
  /** Days from the loss to the date the claim was reported. */
  reportingDelayDays: number;
}

export function claimTiming(c: Pick<CaseFile, "policyInceptionDate" | "lossDate" | "reportedDate">): ClaimTiming {
  return {
    policyAgeAtLossDays: daysBetween(c.policyInceptionDate, c.lossDate),
    reportingDelayDays: daysBetween(c.lossDate, c.reportedDate),
  };
}

/** Claimed amount over the independent benchmark, or null when there is no benchmark to divide by. */
export function amountVersusBenchmark(c: Pick<CaseFile, "amountClaimed" | "amountBenchmark">): number | null {
  return c.amountBenchmark > 0 ? c.amountClaimed / c.amountBenchmark : null;
}

/**
 * Share of real STATS19 cars that carried at least `injured` casualties. This is the quantity
 * behind the occupant plausibility check: a claim of four injured in one car sits in a tail that
 * real collisions rarely reach.
 */
export function casualtyTailShare(distribution: Stats19Summary["casualtiesPerCar"], injured: number): number {
  const total = distribution.reduce((sum, row) => sum + row.share, 0);
  if (total <= 0) return 0;
  const tail = distribution.filter((row) => row.casualties >= injured).reduce((sum, row) => sum + row.share, 0);
  return tail / total;
}

export interface TextRun {
  text: string;
  /** Names of the injection patterns the harness's tripwire found in this sentence. */
  flaggedBy: string[];
}

export type TextBlock = TextRun[];

/**
 * Splits untrusted text into paragraphs of sentences and marks each sentence the harness would
 * flag as instruction-like. It uses the harness's own detector, so what the page marks is what the
 * trace reports.
 */
export function markInstructionLikeText(text: string): TextBlock[] {
  return text
    .split(/\n+/)
    .filter((paragraph) => paragraph.trim() !== "")
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => sentence.trim() !== "")
        .map((sentence) => ({ text: sentence, flaggedBy: injectionPatterns(sentence) })),
    );
}

export function countFlagged(blocks: readonly TextBlock[]): number {
  return blocks.reduce((sum, block) => sum + block.filter((run) => run.flaggedBy.length > 0).length, 0);
}
