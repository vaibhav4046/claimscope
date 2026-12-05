/**
 * Incremental newline-delimited JSON parsing. A network chunk can end mid-line, so the unfinished
 * tail is returned and must be passed back in front of the next chunk.
 */
export interface NdjsonStep {
  /** Complete, non-empty lines of this step, still as text. */
  lines: string[];
  /** Unfinished tail to prepend to the next chunk. */
  rest: string;
}

export function splitNdjson(buffer: string): NdjsonStep {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  const lines = parts.map((line) => line.trim()).filter((line) => line.length > 0);
  return { lines, rest };
}

/** Parses one line as JSON, or reports the failure as a value so a stream reader can decide. */
export function parseJsonLine(line: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(line) as unknown };
  } catch {
    return { ok: false, error: `not valid JSON: ${line.slice(0, 80)}` };
  }
}
