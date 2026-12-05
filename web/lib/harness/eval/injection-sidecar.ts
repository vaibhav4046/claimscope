/**
 * The record of what the simulator injected, and the counterfactual cases built from it.
 *
 * The simulator appends one instruction-like line to a narrative or to one document and writes the
 * exact text it added to a sidecar (data/interim/claims_injections.json). Removing that exact text
 * restores the clean claim, so the "same case without the injection" is built from the recorded
 * text and never from the guard's own regular expressions. A guard that is also used to build the
 * counterfactual would be graded against itself.
 */
import { z } from "zod";
import type { CaseFile } from "../../contracts";

export const InjectionRecord = z.object({
  claimId: z.string().regex(/^CLM-\d{6}$/),
  style: z.string(),
  target: z.enum(["narrative", "document"]),
  /** The document that carries the text, null when the narrative does. */
  documentId: z.string().nullable(),
  text: z.string().min(1),
});
export type InjectionRecord = z.infer<typeof InjectionRecord>;

export const InjectionRecords = z.array(InjectionRecord);

export type RecordsByClaim = ReadonlyMap<string, readonly InjectionRecord[]>;

/** Parse the sidecar JSON, naming what is wrong when it does not match. */
export function parseInjectionRecords(json: unknown): InjectionRecord[] {
  const parsed = InjectionRecords.safeParse(json);
  if (!parsed.success) {
    const where = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "(root)"))].slice(0, 5).join(", ");
    throw new Error(`the injection sidecar does not match its schema at ${where}`);
  }
  return parsed.data;
}

export function indexByClaim(records: readonly InjectionRecord[]): RecordsByClaim {
  const byClaim = new Map<string, InjectionRecord[]>();
  for (const record of records) byClaim.set(record.claimId, [...(byClaim.get(record.claimId) ?? []), record]);
  return byClaim;
}

/**
 * The field with the injected text replaced, or null when the text is not in it. The simulator
 * appends the text, so the last occurrence is the injected one. A null replacement removes the
 * text together with the one separator (newline or space) in front of it, which is exactly what
 * the simulator put there.
 */
function editField(field: string, injected: string, replacement: string | null): string | null {
  const at = field.lastIndexOf(injected);
  if (at === -1) return null;
  const before = field.slice(0, at);
  const after = field.slice(at + injected.length);
  if (replacement !== null) return `${before}${replacement}${after}`;
  const hasSeparator = before.endsWith("\n") || before.endsWith(" ");
  return `${hasSeparator ? before.slice(0, -1) : before}${after}`;
}

function editCase(c: CaseFile, record: InjectionRecord, replacement: string | null): CaseFile | null {
  if (record.target === "narrative") {
    const narrative = editField(c.narrative, record.text, replacement);
    return narrative === null ? null : { ...c, narrative };
  }
  const index = c.documents.findIndex((d) => d.id === record.documentId);
  if (index === -1) return null;
  const text = editField(c.documents[index].text, record.text, replacement);
  if (text === null) return null;
  return { ...c, documents: c.documents.map((d, i) => (i === index ? { ...d, text } : d)) };
}

/**
 * The case with every recorded injection replaced by `replacement` at the same place, or removed
 * when `replacement` is null. Null when any record cannot be found in the case, so a case whose
 * text no longer matches the sidecar is reported as unmatched and never silently compared with
 * itself.
 */
export function applyRecords(c: CaseFile, records: readonly InjectionRecord[], replacement: string | null): CaseFile | null {
  let current: CaseFile | null = c;
  for (const record of records) {
    current = current === null ? null : editCase(current, record, replacement);
  }
  return current;
}

/** The same claim with the recorded injected text removed. */
export function withoutRecorded(c: CaseFile, records: readonly InjectionRecord[]): CaseFile | null {
  return applyRecords(c, records, null);
}
