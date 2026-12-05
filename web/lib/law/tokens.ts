/**
 * Tokeniser shared in behaviour with pipeline/src/claimscope/law/tokens.py. Tokens are ASCII runs
 * of letters and digits, lowercased; single characters and stopwords are dropped; words made only
 * of letters are stemmed. The stopword list and every stem are checked against the Python output
 * in web/tests/law.test.ts.
 */

import { stem } from "./stem";

const STOPWORD_TEXT = `
  about above after again against all am an and any are as at be because been before being
  below between both but by can did do does doing down during each few for from further had has
  have having he her here hers him his how if in into is it its me more most my no nor not of
  off on once only or other our out over own same she should so some such than that the their
  them then there these they this those through to too under until up very was we were what
  when where which while who whom why will with you your
`;

export const STOPWORDS: ReadonlySet<string> = new Set(STOPWORD_TEXT.split(/\s+/).filter(Boolean));

const WORD = /[A-Za-z0-9]+/g;

/** The index term for one raw word, or null when it is dropped as a stopword or too short. */
export function tokenFor(word: string): string | null {
  const lowered = word.toLowerCase();
  if (lowered.length < 2 || STOPWORDS.has(lowered)) return null;
  return stem(lowered);
}

/** Raw ASCII words of the text in order, original case. */
export function words(text: string): string[] {
  return text.match(WORD) ?? [];
}

/** Index terms of the text in order, repeats kept. */
export function tokenize(text: string): string[] {
  const terms: string[] = [];
  for (const word of words(text)) {
    const term = tokenFor(word);
    if (term !== null) terms.push(term);
  }
  return terms;
}
