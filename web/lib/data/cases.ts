import { z } from "zod";
import { CaseFile } from "../contracts";
import { loadArtifact } from "./load";

const Cases = z.array(CaseFile);
const caseIndexes = new WeakMap<readonly CaseFile[], Map<string, CaseFile>>();

/** Every case in cases.json, in file order. */
export function getCases(): readonly CaseFile[] {
  return loadArtifact("cases.json", Cases);
}

/** One case by id, or undefined when the id is not in the book. */
export function getCase(id: string): CaseFile | undefined {
  const cases = getCases();
  let index = caseIndexes.get(cases);
  if (index === undefined) {
    index = new Map(cases.map((c) => [c.id, c]));
    caseIndexes.set(cases, index);
  }
  return index.get(id);
}
