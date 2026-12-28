/**
 * Number formatting and number checking share one rounding rule, so a statement built with the
 * formatters always passes the checker, and a statement with an altered number does not.
 */

export const roundTo = (value: number, decimals: number): number => Number(value.toFixed(decimals));

export const fmtNum = (value: number, decimals = 2): string => String(roundTo(value, decimals));

export const fmtPct = (share: number, decimals = 1): string => `${roundTo(share * 100, decimals)}%`;

/** A fraud probability, with the same two-decimal ends as the interface (format.ts). */
export const fmtProbability = (share: number): string => fmtPct(share, share >= 0.999 || share <= 0.001 ? 2 : 1);

export function fmtGbp(value: number): string {
  const whole = roundTo(Math.abs(value), 0);
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${value < 0 ? "-" : ""}£${grouped}`;
}

export interface NumberToken {
  readonly raw: string;
  /** Absolute value: a sign in prose such as "+0.84" is not a separate claim. */
  readonly value: number;
  readonly decimals: number;
  readonly percent: boolean;
}

/**
 * Identifiers carry digits that are not quantities: claim, ring, evidence, list and chunk ids, dates,
 * and the name of the STATS19 dataset (a letter-digit token that the report templates use).
 */
const IDENTIFIERS: readonly RegExp[] = [
  /\bSTATS19\b/g,
  /\b[A-Z]{2,}-\d+\b/g,
  /\bE\d+\b/g,
  /\b(?:UK|OFAC):[\w-]+/g,
  /\b[a-z]+-\d{4}-\d+:[\w.]+/g,
  /\b\d{4}-\d{2}-\d{2}\b/g,
];
const DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const ID_LIKE = /\b[A-Z]{2,}-\d+\b|\b(?:UK|OFAC):[\w-]+/g;
const EVIDENCE_ID = /\bE\d+\b/g;
/**
 * Digits may touch letters (GBP50000, p99): only a digit or a dot directly before them means they
 * belong to a longer number or to a reference such as "s.2".
 */
const NUMBER = /(?<![\d.])[+-]?£?\d[\d,]*(?:\.\d+)?%?/g;

const INVISIBLE = new RegExp(`[${String.fromCharCode(0x00ad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff)}]`, "g");

/**
 * Fold compatibility forms (full-width digits, wide pound and percent signs, superscripts) to their
 * plain equivalents and drop invisible characters, so a number cannot hide behind its encoding.
 * Digits of other scripts are not folded: the tripwire is not the defence (see report.ts).
 */
export function foldText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "");
}

function withoutIdentifiers(text: string): string {
  return IDENTIFIERS.reduce((rest, pattern) => rest.replace(pattern, " "), text);
}

const UNITS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALES: Readonly<Record<string, number>> = { hundred: 100, thousand: 1_000, million: 1_000_000 };
const NUMBER_WORD = [...Object.keys(UNITS), ...Object.keys(SCALES)].join("|");
/** A run of number words ("three hundred and five", "twenty-one"), optionally followed by percent. */
const SPELLED = new RegExp(`\\b(?:${NUMBER_WORD})(?:[\\s-]+(?:and[\\s-]+)?(?:${NUMBER_WORD}))*\\b(\\s+(?:per\\s?cent|percent)\\b)?`, "gi");

function spelledValue(words: readonly string[]): number {
  let total = 0;
  let current = 0;
  for (const word of words) {
    const unit = UNITS[word];
    const scale = SCALES[word];
    if (unit !== undefined) current += unit;
    else if (word === "hundred") current = (current || 1) * 100;
    else if (scale !== undefined) {
      total += (current || 1) * scale;
      current = 0;
    }
  }
  return total + current;
}

function digitTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const raw of text.match(NUMBER) ?? []) {
    const digits = raw.replace(/[+\-£,%]/g, "");
    const value = Number(digits);
    if (!Number.isFinite(value)) continue;
    tokens.push({ raw, value, decimals: digits.split(".")[1]?.length ?? 0, percent: raw.endsWith("%") });
  }
  return tokens;
}

/** A lone "one" is the pronoun or determiner ("no one", "one of"), not a quantity worth checking. */
function spelledTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of text.matchAll(SPELLED)) {
    const words = match[0].toLowerCase().split(/[\s-]+/).filter((w) => Object.hasOwn(UNITS, w) || Object.hasOwn(SCALES, w));
    if (words.length === 1 && words[0] === "one") continue;
    tokens.push({ raw: match[0].trim(), value: spelledValue(words), decimals: 0, percent: match[1] !== undefined });
  }
  return tokens;
}

/**
 * Quantities written in the text, ignoring identifiers and dates: digits (also glued to letters or a
 * currency code, and full-width), and spelled-out numbers from zero to a million.
 */
export function numberTokens(text: string): NumberToken[] {
  const plain = withoutIdentifiers(foldText(text));
  return [...digitTokens(plain), ...spelledTokens(plain)];
}

/** Dates (YYYY-MM-DD), claim-style ids and evidence ids mentioned in the text. */
export function referencesIn(text: string): { dates: string[]; ids: string[]; evidenceIds: string[] } {
  const plain = foldText(text);
  return {
    dates: plain.match(DATE) ?? [],
    ids: plain.match(ID_LIKE) ?? [],
    evidenceIds: plain.match(EVIDENCE_ID) ?? [],
  };
}

/** Every number found in a JSON value, including numbers written inside its strings. */
export function collectNumbers(value: unknown, into: number[] = []): number[] {
  if (typeof value === "number") {
    if (Number.isFinite(value)) into.push(Math.abs(value));
  } else if (typeof value === "string") {
    for (const token of numberTokens(value)) into.push(token.value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, into);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) collectNumbers(item, into);
  }
  return into;
}

/** A token is supported when some source number rounds to it at the precision it was written with. */
export function isSupported(token: NumberToken, sources: readonly number[]): boolean {
  return sources.some(
    (source) =>
      roundTo(source, token.decimals) === token.value ||
      (token.percent && roundTo(source * 100, token.decimals) === token.value),
  );
}
