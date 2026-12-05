export interface Segment {
  text: string;
  match: boolean;
}

const WORD = /[\p{L}\p{N}]+/gu;
/** A term shorter than this must equal the word. */
const MIN_PREFIX_LENGTH = 3;
/** Stems this short ("act") may only gain a plural s, or "act" would mark "action" and "actual". */
const SHORT_STEM_LENGTH = 3;
const SHORT_STEM_SUFFIX = 1;
/** Longest inflection a longer stem may be missing: "represent" to "representations" is 6 letters. */
const MAX_SUFFIX_LENGTH = 6;

/**
 * Matched terms from the search are index terms, so they are stems: "false" is stored as "fals"
 * and "dishonestly" as "dishonestli". A trailing "i" is the stemmer's rewrite of "y", so the
 * form without it is tried as well.
 */
function stemForms(term: string): string[] {
  const lowered = term.trim().toLowerCase();
  if (lowered === "") return [];
  return lowered.length > 2 && lowered.endsWith("i") ? [lowered, lowered.slice(0, -1)] : [lowered];
}

function allowedSuffix(form: string): number {
  if (form.length < MIN_PREFIX_LENGTH) return 0;
  return form.length <= SHORT_STEM_LENGTH ? SHORT_STEM_SUFFIX : MAX_SUFFIX_LENGTH;
}

function wordMatches(word: string, forms: readonly string[]): boolean {
  const lowered = word.toLowerCase();
  return forms.some((form) => lowered.startsWith(form) && lowered.length - form.length <= allowedSuffix(form));
}

/** Joins neighbouring pieces of the same kind, and bridges a lone space between two matches. */
function mergeRuns(pieces: readonly Segment[]): Segment[] {
  const merged: Segment[] = [];
  pieces.forEach((piece, index) => {
    const bridge =
      !piece.match &&
      /^\s+$/.test(piece.text) &&
      pieces[index - 1]?.match === true &&
      pieces[index + 1]?.match === true;
    const match = piece.match || bridge;
    const last = merged[merged.length - 1];
    if (last && last.match === match) merged[merged.length - 1] = { text: last.text + piece.text, match };
    else merged.push({ text: piece.text, match });
  });
  return merged;
}

/**
 * Splits a snippet into plain and highlighted runs. The runs always join back into the exact
 * input, so highlighting can never change what a statute says.
 * ponytail: prefix matching can mark a word the stemmer would not have conflated (for example
 * "falsehood" and "falsify" for the stem "fals"). Port the stemmer to the client if that matters.
 */
export function highlightSnippet(snippet: string, matchedTerms: readonly string[]): Segment[] {
  const forms = matchedTerms.flatMap(stemForms);
  if (forms.length === 0) return snippet === "" ? [] : [{ text: snippet, match: false }];
  const pieces: Segment[] = [];
  let cursor = 0;
  for (const found of snippet.matchAll(WORD)) {
    if (found.index > cursor) pieces.push({ text: snippet.slice(cursor, found.index), match: false });
    pieces.push({ text: found[0], match: wordMatches(found[0], forms) });
    cursor = found.index + found[0].length;
  }
  if (cursor < snippet.length) pieces.push({ text: snippet.slice(cursor), match: false });
  return mergeRuns(pieces);
}
