/** Number and date formatting. Fixed locale and UTC so server and client render identical text. */

const INT = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function formatInt(value: number): string {
  return INT.format(value);
}

export function formatCompact(value: number): string {
  return COMPACT.format(value);
}

export function formatGbp(value: number): string {
  return GBP.format(value);
}

/** Share in [0, 1] as a percentage with the given decimals. */
export function formatPercent(share: number, digits = 1): string {
  return `${(share * 100).toFixed(digits)}%`;
}

/**
 * A fraud probability. The model is capped just short of 0 and 1 (99.95% at the top), so the two
 * ends get a second decimal: one decimal would print the cap as a certain 100.0%.
 */
export function formatProbability(share: number): string {
  return formatPercent(share, share >= 0.999 || share <= 0.001 ? 2 : 1);
}

/** Fixed decimals for model scores such as PR-AUC. */
export function formatScore(value: number, digits = 3): string {
  return value.toFixed(digits);
}

export function formatDate(iso: string): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : DATE.format(parsed);
}

export function formatDateTime(iso: string): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : `${DATE_TIME.format(parsed)} UTC`;
}

/** "snake_case_code" to "Snake case code". */
export function humanise(code: string): string {
  const spaced = code.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatInt(count)} ${count === 1 ? singular : pluralForm}`;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

/** File size in decimal units with one decimal above a kilobyte: 12539203 becomes "12.5 MB". */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < BYTE_UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}
