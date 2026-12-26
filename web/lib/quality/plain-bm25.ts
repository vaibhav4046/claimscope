/**
 * The plain baseline for statute retrieval: textbook BM25 (k1 1.2, b 0.75) over the heading and
 * text of each chunk, lowercase words, no stemming, no stopword list, no field weights, no phrase
 * terms and no abstain threshold. It abstains only when no word matches at all.
 */
import type { LawChunk } from "@/lib/contracts";

const K1 = 1.2;
const B = 0.75;
const WORD = /[a-z0-9]+/g;

const tokens = (text: string): string[] => text.toLowerCase().match(WORD) ?? [];

export function plainBm25(chunks: readonly LawChunk[]): (query: string) => string[] {
  const docs = chunks.map((c) => tokens(`${c.heading} ${c.text}`));
  const average = docs.reduce((sum, d) => sum + d.length, 0) / docs.length;
  const counts = docs.map((d) => d.reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map<string, number>()));
  const frequency = new Map<string, number>();
  for (const map of counts) for (const term of map.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);

  return (query) => {
    const terms = [...new Set(tokens(query))];
    const scored: Array<[number, number]> = [];
    docs.forEach((doc, i) => {
      let score = 0;
      for (const term of terms) {
        const tf = counts[i].get(term);
        if (tf === undefined) continue;
        const df = frequency.get(term) ?? 0;
        const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
        score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * doc.length) / average));
      }
      if (score > 0) scored.push([score, i]);
    });
    return scored.sort((a, c) => c[0] - a[0] || a[1] - c[1]).map(([, i]) => chunks[i].id);
  };
}
