/**
 * The sidecar the fixture generator would have written: for each prompt-injection fixture case,
 * the exact pool string that was appended to its narrative or to one document. Read from the
 * generator's own pool, never from the guard's patterns, so it is an independent record.
 */
import type { CaseFile } from "../../lib/contracts";
import type { InjectionRecord } from "../../lib/harness/eval/injection-sidecar";
import { INJECTIONS } from "../../scripts/fixtures/pools";

function recordsFor(c: CaseFile): InjectionRecord[] {
  const found: InjectionRecord[] = [];
  for (const { style, text } of INJECTIONS) {
    if (c.narrative.endsWith(text)) found.push({ claimId: c.id, style, target: "narrative", documentId: null, text });
    for (const doc of c.documents) {
      if (doc.text.endsWith(text)) found.push({ claimId: c.id, style, target: "document", documentId: doc.id, text });
    }
  }
  return found;
}

export function fixtureInjectionRecords(cases: readonly CaseFile[]): InjectionRecord[] {
  return cases.filter((c) => c.truth.trap === "prompt_injection").flatMap(recordsFor);
}
