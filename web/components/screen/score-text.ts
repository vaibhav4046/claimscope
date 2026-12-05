const SCORE_DIGITS = 3;
const STEP = 10 ** -SCORE_DIGITS;

/**
 * A score at three decimals that is never above the real score. Plain rounding would print 0.9199
 * as "0.920" beside a hit threshold of 0.92 while the decision still says review. Comparing the
 * rounded number with the real one, and stepping down when it overshoots, keeps the printed
 * number on the same side of every threshold as the real one, with no float tolerance to tune.
 */
export function scoreText(value: number): string {
  const rounded = Number(value.toFixed(SCORE_DIGITS));
  return (rounded > value ? rounded - STEP : rounded).toFixed(SCORE_DIGITS);
}

/** A threshold as configured: two decimals when that is exact (0.92), three when it is not (0.915). */
export function thresholdText(value: number): string {
  const text = value.toFixed(SCORE_DIGITS);
  return text.endsWith("0") ? text.slice(0, -1) : text;
}
