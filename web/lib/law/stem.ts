/**
 * Porter stemmer, ported to match snowballstemmer's "porter" (the Python reference in
 * pipeline/src/claimscope/law/tokens.py) on every input. web/tests/law.test.ts replays the
 * Python output for the whole corpus vocabulary, so a drift here fails the build.
 *
 * Input is a lowercase ASCII word of letters only. A "y" that acts as a consonant (word-initial,
 * or after a vowel) is held as "Y" while the rules run so that it is not treated as a vowel.
 */

const VOWELS: ReadonlySet<string> = new Set(["a", "e", "i", "o", "u", "y"]);
const NOT_SHORT_END: ReadonlySet<string> = new Set(["Y", "a", "e", "i", "o", "u", "w", "x", "y"]);

type Rule = readonly [suffix: string, replacement: string];

const STEP_2: readonly Rule[] = [
  ["ization", "ize"],
  ["ational", "ate"],
  ["iveness", "ive"],
  ["fulness", "ful"],
  ["ousness", "ous"],
  ["tional", "tion"],
  ["biliti", "ble"],
  ["entli", "ent"],
  ["ousli", "ous"],
  ["alism", "al"],
  ["aliti", "al"],
  ["iviti", "ive"],
  ["ation", "ate"],
  ["alli", "al"],
  ["anci", "ance"],
  ["enci", "ence"],
  ["abli", "able"],
  ["izer", "ize"],
  ["ator", "ate"],
  ["eli", "e"],
];

const STEP_3: readonly Rule[] = [
  ["icate", "ic"],
  ["ative", ""],
  ["alize", "al"],
  ["iciti", "ic"],
  ["ical", "ic"],
  ["ness", ""],
  ["ful", ""],
];

/** Step 4 suffixes are removed outright; "ion" only after s or t (handled separately). */
const STEP_4: readonly string[] = [
  "ement",
  "ment",
  "ance",
  "ence",
  "able",
  "ible",
  "ant",
  "ent",
  "ism",
  "ate",
  "iti",
  "ous",
  "ive",
  "ize",
  "ion",
  "ic",
  "al",
  "er",
  "ou",
];

interface Regions {
  /** Index where R1 starts: after the first non-vowel that follows a vowel. */
  readonly r1: number;
  /** Index where R2 starts: the same rule applied again inside R1. */
  readonly r2: number;
}

function hasVowel(text: string): boolean {
  for (const char of text) if (VOWELS.has(char)) return true;
  return false;
}

function markConsonantY(word: string): string {
  const chars = [...word];
  if (chars[0] === "y") chars[0] = "Y";
  for (let i = 0; i + 1 < chars.length; i += 1) {
    if (VOWELS.has(chars[i] ?? "") && chars[i + 1] === "y") chars[i + 1] = "Y";
  }
  return chars.join("");
}

function regionStart(word: string, from: number): number {
  let i = from;
  while (i < word.length && !VOWELS.has(word[i] ?? "")) i += 1;
  i += 1;
  while (i < word.length && VOWELS.has(word[i] ?? "")) i += 1;
  return i < word.length ? i + 1 : word.length;
}

function findRegions(word: string): Regions {
  const r1 = regionStart(word, 0);
  return { r1, r2: regionStart(word, r1) };
}

/** Ends consonant-vowel-consonant, the last consonant not w, x or y (Porter's *o). */
function endsShortSyllable(word: string, end: number): boolean {
  if (end < 3) return false;
  const last = word[end - 1] ?? "";
  const middle = word[end - 2] ?? "";
  const first = word[end - 3] ?? "";
  return !NOT_SHORT_END.has(last) && VOWELS.has(middle) && !VOWELS.has(first);
}

function step1a(word: string): string {
  if (word.endsWith("sses")) return word.slice(0, -2);
  if (word.endsWith("ies")) return `${word.slice(0, -3)}i`;
  if (word.endsWith("ss")) return word;
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

const DOUBLED_CONSONANT = /(?:bb|dd|ff|gg|mm|nn|pp|rr|tt)$/;

function repairStem(stem: string, r1: number): string {
  if (/(?:bl|at|iz)$/.test(stem)) return `${stem}e`;
  if (DOUBLED_CONSONANT.test(stem)) return stem.slice(0, -1);
  if (stem.length === r1 && endsShortSyllable(stem, stem.length)) return `${stem}e`;
  return stem;
}

function step1b(word: string, { r1 }: Regions): string {
  if (word.endsWith("eed")) return r1 <= word.length - 3 ? word.slice(0, -1) : word;
  const suffix = word.endsWith("ed") ? "ed" : word.endsWith("ing") ? "ing" : "";
  if (suffix === "") return word;
  const stem = word.slice(0, -suffix.length);
  return hasVowel(stem) ? repairStem(stem, r1) : word;
}

function step1c(word: string): string {
  const last = word[word.length - 1];
  if (last !== "y" && last !== "Y") return word;
  const rest = word.slice(0, -1);
  return hasVowel(rest) ? `${rest}i` : word;
}

function replaceSuffix(word: string, rules: readonly Rule[], r1: number): string {
  for (const [suffix, replacement] of rules) {
    if (!word.endsWith(suffix)) continue;
    return r1 <= word.length - suffix.length ? word.slice(0, -suffix.length) + replacement : word;
  }
  return word;
}

function step4(word: string, { r2 }: Regions): string {
  const suffix = STEP_4.find((candidate) => word.endsWith(candidate));
  if (suffix === undefined) return word;
  const cut = word.length - suffix.length;
  if (r2 > cut) return word;
  if (suffix === "ion" && !/[st]$/.test(word.slice(0, cut))) return word;
  return word.slice(0, cut);
}

function step5(word: string, { r1, r2 }: Regions): string {
  let result = word;
  if (result.endsWith("e")) {
    const cut = result.length - 1;
    if (r2 <= cut || (r1 <= cut && !endsShortSyllable(result, cut))) result = result.slice(0, cut);
  }
  const cut = result.length - 1;
  return result.endsWith("ll") && r2 <= cut ? result.slice(0, cut) : result;
}

/** Stem a lowercase ASCII word. Words containing a digit are returned unchanged. */
export function stem(word: string): string {
  if (/\d/.test(word)) return word;
  const marked = markConsonantY(word);
  const regions = findRegions(marked);
  let current = step1a(marked);
  current = step1b(current, regions);
  current = step1c(current);
  current = replaceSuffix(current, STEP_2, regions.r1);
  current = replaceSuffix(current, STEP_3, regions.r1);
  current = step4(current, regions);
  current = step5(current, regions);
  return current.replaceAll("Y", "y");
}
