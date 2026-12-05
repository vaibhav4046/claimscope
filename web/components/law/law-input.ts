/** Same limits as the search route: 3 to 300 characters after trimming. */
export const LAW_QUERY_MIN = 3;
export const LAW_QUERY_MAX = 300;
/** The search route accepts 1 to 8, so 8 is the largest count the form offers. */
export const RESULT_COUNTS = [3, 5, 8] as const;
export type ResultCount = (typeof RESULT_COUNTS)[number];
export const DEFAULT_RESULT_COUNT: ResultCount = 5;

export type QueryCheck = { ok: true; query: string } | { ok: false; message: string };

export function validateLawQuery(raw: string): QueryCheck {
  const query = raw.trim();
  if (query.length === 0) return { ok: false, message: "Enter a phrase to search for." };
  if (query.length < LAW_QUERY_MIN) return { ok: false, message: `Use at least ${LAW_QUERY_MIN} characters.` };
  if (query.length > LAW_QUERY_MAX) {
    return { ok: false, message: `Use ${LAW_QUERY_MAX} characters or fewer (this has ${query.length}).` };
  }
  return { ok: true, query };
}

/** Select values arrive as text. Anything that is not one of the offered counts falls back to the default. */
export function parseResultCount(raw: string): ResultCount {
  return RESULT_COUNTS.find((count) => String(count) === raw) ?? DEFAULT_RESULT_COUNT;
}

/** A search param can be absent or repeated. The first value wins, so ?q=a&q=b reads as "a". */
export function readQueryParam(value: string | string[] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() ?? "";
}

/** The current address with ?q= set to the query: other params and the hash are kept. */
export function addressWithQuery(currentHref: string, query: string): string {
  const url = new URL(currentHref);
  url.searchParams.set("q", query);
  return `${url.pathname}${url.search}${url.hash}`;
}
