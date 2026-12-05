import shared from "./shared.json";

/**
 * Name normaliser. Python twin: pipeline/src/claimscope/aml/normalise.py. Both read shared.json,
 * and golden vectors in tests/fixtures/aml_golden.json pin identical output.
 *
 * Steps: lowercase, transliterate through the table, NFKD, drop combining marks, turn every
 * character that is not a letter or digit into a space, split, drop honorific tokens. The table
 * runs before NFKD so a Cyrillic short i or a Greek accented vowel keeps its romanisation.
 */
const TRANSLIT = new Map<string, string>(Object.entries(shared.translit));
const HONORIFICS = new Set<string>(shared.honorifics);
const COMBINING_MARK = /\p{M}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function normaliseName(raw: string): string {
  let mapped = "";
  for (const ch of raw.toLowerCase()) mapped += TRANSLIT.get(ch) ?? ch;
  let kept = "";
  for (const ch of mapped.normalize("NFKD")) {
    if (COMBINING_MARK.test(ch)) continue;
    kept += LETTER_OR_DIGIT.test(ch) ? ch : " ";
  }
  const words = kept.split(" ").filter((word) => word.length > 0);
  const stripped = words.filter((word) => !HONORIFICS.has(word));
  return (stripped.length > 0 ? stripped : words).join(" ");
}

export function tokensOf(normalised: string): string[] {
  return normalised.length > 0 ? normalised.split(" ") : [];
}
