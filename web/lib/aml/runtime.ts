import type { ScreenRequest, ScreenResult } from "@/lib/contracts";
import type { MatcherConfig } from "./config";
import { loadSanctions } from "./load";
import { NameIndex } from "./name-index";
import { normaliseName } from "./normalise";
import { screenWith } from "./screen";
import { type PairScore, prepare, scorePair } from "./similarity";

interface Screener {
  readonly index: NameIndex;
  readonly config: MatcherConfig;
}

let screener: Screener | undefined;

/** The inverted index is built on first use, not at import, so cold starts that never screen stay cheap. */
function getScreener(): Screener {
  if (screener) return screener;
  const data = loadSanctions();
  screener = { index: new NameIndex(data.entries), config: data.matcher };
  return screener;
}

/** Screen one payee against both lists. The result holds at most 10 matches. */
export function screenName(request: ScreenRequest): ScreenResult {
  const { index, config } = getScreener();
  return screenWith(index, config, request);
}

/** Raw similarity components between two names, each normalised first. Used by parity tests. */
export function scoreNamePair(first: string, second: string): PairScore {
  return scorePair(prepare(normaliseName(first)), prepare(normaliseName(second)));
}
