import type { SanctionsEntry } from "@/lib/contracts";
import type { MatcherConfig } from "./config";
import { type PreparedName, prepare } from "./similarity";

export type NameKind = SanctionsEntry["names"][number]["kind"];

export interface NameRecord {
  readonly entryIndex: number;
  readonly nameIndex: number;
  readonly kind: NameKind;
  readonly prepared: PreparedName;
}

interface Ranked {
  readonly dice: number;
  readonly id: number;
}

function compareRanked(x: Ranked, y: Ranked): number {
  if (x.dice !== y.dice) return x.dice > y.dice ? -1 : 1;
  return x.id - y.id;
}

/**
 * Token and character-trigram inverted index over every name variant. Python twin: Matcher in
 * pipeline/src/claimscope/aml/match.py. Candidate generation keeps the top names by trigram
 * Dice overlap plus every name that shares a rare token.
 */
export class NameIndex {
  readonly records: NameRecord[] = [];
  private readonly trigramPostings = new Map<string, number[]>();
  private readonly tokenPostings = new Map<string, number[]>();
  private readonly overlap: Int32Array;

  constructor(readonly entries: readonly SanctionsEntry[]) {
    entries.forEach((entry, entryIndex) => {
      entry.names.forEach((name, nameIndex) => {
        const id = this.records.length;
        const prepared = prepare(name.normalised);
        this.records.push({ entryIndex, nameIndex, kind: name.kind, prepared });
        for (const gram of prepared.trigrams.keys()) append(this.trigramPostings, gram, id);
        for (const token of new Set(prepared.tokens)) append(this.tokenPostings, token, id);
      });
    });
    this.overlap = new Int32Array(this.records.length);
  }

  candidateIds(query: PreparedName, requestType: string | undefined, config: MatcherConfig): number[] {
    const touched: number[] = [];
    for (const gram of query.trigrams.keys()) {
      for (const id of this.trigramPostings.get(gram) ?? []) {
        if (this.overlap[id] === 0) touched.push(id);
        this.overlap[id]++;
      }
    }
    const ranked: Ranked[] = [];
    for (const id of touched) {
      const denominator = query.trigrams.size + this.records[id].prepared.trigrams.size;
      const dice = (2 * this.overlap[id]) / denominator;
      this.overlap[id] = 0;
      if (dice >= config.candidates.minDice) ranked.push({ dice, id });
    }
    ranked.sort(compareRanked);
    const chosen = new Set(ranked.slice(0, config.candidates.limit).map((item) => item.id));
    for (const token of new Set(query.tokens)) {
      const posting = this.tokenPostings.get(token) ?? [];
      if (posting.length <= config.candidates.rareTokenDf) for (const id of posting) chosen.add(id);
    }
    return [...chosen].filter((id) => this.typeAllowed(id, requestType)).sort((a, b) => a - b);
  }

  private typeAllowed(id: number, requestType: string | undefined): boolean {
    if (requestType === undefined) return true;
    const entryType = this.entries[this.records[id].entryIndex].type;
    return entryType === requestType || entryType === "unknown";
  }
}

function append(map: Map<string, number[]>, key: string, id: number): void {
  const posting = map.get(key);
  if (posting) posting.push(id);
  else map.set(key, [id]);
}
