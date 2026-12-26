/**
 * Structured logs: one JSON object per line on stdout or stderr, which every host collects as is.
 * Never log request bodies, claim text or names; ids, sizes, times and outcomes are enough to
 * follow a request.
 */
export type Level = "info" | "warn" | "error";

export type Fields = Readonly<Record<string, string | number | boolean | null | undefined>>;

export function log(level: Level, msg: string, fields: Fields = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
