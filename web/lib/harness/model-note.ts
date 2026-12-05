/**
 * The one place a language model's free text can appear in a report: a single line in `limits`,
 * prefixed so it is plain to see what it is. The report contract has no field for it, so the prefix
 * is the marker. The text is plain (no markup, no control characters), length-capped, and never
 * counts as a finding, a summary or a next step. ReportView shows it in its own "unverified" block.
 *
 * This file is imported by the UI, so it stays free of server-only imports.
 */
import { foldText } from "./numfmt";

export const MODEL_NOTE_PREFIX = "Model note (unverified): ";
export const MODEL_NOTE_MAX = 400;

const MARKUP = /[<>`]/g;

/** Plain text, one line, at most MODEL_NOTE_MAX characters. Empty when nothing printable is left. */
export function plainNote(raw: string): string {
  const text = foldText(raw).replace(/\p{Cc}/gu, " ").replace(MARKUP, "").replace(/\s+/g, " ").trim();
  return text.length > MODEL_NOTE_MAX ? `${text.slice(0, MODEL_NOTE_MAX - 3).trimEnd()}...` : text;
}

export function noteLine(text: string): string {
  return `${MODEL_NOTE_PREFIX}${text}`;
}

/** The report's limits without the model note, and the note when there is one. */
export function splitModelNote(limits: readonly string[]): { readonly limits: string[]; readonly note: string | undefined } {
  const isNote = (line: string): boolean => line.startsWith(MODEL_NOTE_PREFIX);
  const note = limits.find(isNote);
  return { limits: limits.filter((line) => !isNote(line)), note: note?.slice(MODEL_NOTE_PREFIX.length) };
}
