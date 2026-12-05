import type { Contribution } from "@/lib/contracts";
import { humanise } from "@/lib/format";

/** Layout maths for the diverging contribution bars, kept apart from the markup so it is tested. */

export interface ContributionRow {
  feature: string;
  label: string;
  value: number;
  contribution: number;
  direction: "raises" | "lowers" | "neutral";
  /** Bar length as a share of the whole track. The zero axis is at 50, so the longest bar is 50. */
  widthPercent: number;
}

/** A real but tiny contribution still gets a visible sliver instead of vanishing. */
const MIN_VISIBLE_PERCENT = 0.75;

/** Largest absolute contribution first. Ties break on name so the order never shuffles. */
export function layoutContributions(contributions: readonly Contribution[]): ContributionRow[] {
  const sorted = [...contributions].sort(
    (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution) || a.feature.localeCompare(b.feature),
  );
  const peak = sorted.length > 0 ? Math.abs(sorted[0].contribution) : 0;
  return sorted.map((item) => {
    const size = Math.abs(item.contribution);
    const share = peak === 0 ? 0 : (size / peak) * 50;
    return {
      feature: item.feature,
      label: humanise(item.feature),
      value: item.value,
      contribution: item.contribution,
      direction: item.contribution > 0 ? "raises" : item.contribution < 0 ? "lowers" : "neutral",
      widthPercent: size === 0 ? 0 : Math.max(share, MIN_VISIBLE_PERCENT),
    };
  });
}

const VALUE_FORMAT = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

export function formatFeatureValue(value: number): string {
  return VALUE_FORMAT.format(value);
}

/** Signed log-odds with a plain hyphen for the minus, and no sign on a value that rounds to zero. */
export function formatSigned(value: number, digits = 2): string {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return (0).toFixed(digits);
  return `${value > 0 ? "+" : "-"}${text}`;
}
