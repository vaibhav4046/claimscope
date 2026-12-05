/**
 * Returns the address only when it is a plain web link. A contract check accepts any URL scheme,
 * so a javascript: or data: address in an artifact would otherwise become a live href.
 */
export function httpUrlOrNull(value: string): string | null {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : null;
  } catch {
    // An unparseable address is the signal this function exists to report, so null is the answer.
    return null;
  }
}
