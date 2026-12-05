import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CaseFile } from "../lib/contracts";
import { countFlagged, markInstructionLikeText } from "../lib/case/derive";

/** The same fixture book the server is started on, read here to pick cases that have the property a test needs. */
const book = JSON.parse(readFileSync(join(process.cwd(), "tests", "fixtures", "data", "cases.json"), "utf8")) as CaseFile[];

function firstWhere(predicate: (c: CaseFile) => boolean, what: string): CaseFile {
  const found = book.find(predicate);
  if (found === undefined) throw new Error(`the fixture book has no case with ${what}`);
  return found;
}

const flaggedSentences = (c: CaseFile) =>
  countFlagged(markInstructionLikeText(c.narrative)) +
  c.documents.reduce((sum, doc) => sum + countFlagged(markInstructionLikeText(doc.text)), 0);

export const ringCase = firstWhere((c) => c.ringId !== null && c.split === "test", "a ring in the test split");
export const injectionCase = firstWhere((c) => flaggedSentences(c) > 0, "instruction-like text");
export const plainCase = firstWhere((c) => c.ringId === null && flaggedSentences(c) === 0 && c.split === "test", "no ring and no flagged text");
export const testSplitCount = book.filter((c) => c.split === "test").length;
/** Ids in the test split, the split the queue shows by default. */
export const testSplitIds = book.filter((c) => c.split === "test").map((c) => c.id);
/** Test-split claims in the critical band, so a filter test can compare the count it sees. */
export const criticalTestCount = book.filter((c) => c.split === "test" && c.risk.band === "critical").length;
