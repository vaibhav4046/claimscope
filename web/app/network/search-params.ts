/**
 * URL state of the Network sheet: sort column, direction, page and the selected ring. Everything
 * arrives from the address bar, so it is parsed strictly and any junk falls back to the defaults
 * instead of throwing or rendering a blank page.
 */
export const PAGE_SIZE = 25;
const MAX_PAGE = 100_000;
const RING_ID = /^RING-\d{4}$/;
const PAGE_NUMBER = /^[1-9]\d{0,5}$/;

export type SortKey = "score" | "size";
export type SortDir = "asc" | "desc";

export interface NetworkState {
  sort: SortKey;
  dir: SortDir;
  page: number;
  ring: string | null;
}

export type RawParams = Readonly<Record<string, string | string[] | undefined>>;

export const DEFAULT_STATE: NetworkState = { sort: "score", dir: "desc", page: 1, ring: null };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseNetworkParams(raw: RawParams): NetworkState {
  const sort = first(raw.sort);
  const dir = first(raw.dir);
  const page = first(raw.page);
  const ring = first(raw.ring);
  return {
    sort: sort === "size" || sort === "score" ? sort : DEFAULT_STATE.sort,
    dir: dir === "asc" || dir === "desc" ? dir : DEFAULT_STATE.dir,
    page: page !== undefined && PAGE_NUMBER.test(page) ? Math.min(Number(page), MAX_PAGE) : DEFAULT_STATE.page,
    ring: ring !== undefined && RING_ID.test(ring) ? ring : DEFAULT_STATE.ring,
  };
}

/** Href for a state. Default values are left out so the common URL stays short and canonical. */
export function networkHref(state: NetworkState, hash?: string): string {
  const query = new URLSearchParams();
  if (state.sort !== DEFAULT_STATE.sort) query.set("sort", state.sort);
  if (state.dir !== DEFAULT_STATE.dir) query.set("dir", state.dir);
  if (state.page !== DEFAULT_STATE.page) query.set("page", String(state.page));
  if (state.ring) query.set("ring", state.ring);
  const text = query.toString();
  return `/network${text ? `?${text}` : ""}${hash ? `#${hash}` : ""}`;
}

/** State after a header button is pressed: the same column flips direction, a new one starts high to low. */
export function nextSortState(state: NetworkState, key: SortKey): NetworkState {
  if (state.sort === key) return { ...state, dir: state.dir === "desc" ? "asc" : "desc", page: 1 };
  return { ...state, sort: key, dir: "desc", page: 1 };
}

/** Stable sort with the ring id as the tie-break, so equal scores never reshuffle between loads. */
export function sortRings<T extends { id: string; score: number; size: number }>(
  rings: readonly T[],
  sort: SortKey,
  dir: SortDir,
): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rings].sort((a, b) => sign * (a[sort] - b[sort]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface Page<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number;
  /** 1-based position of the first and last item shown, both 0 when the list is empty. */
  from: number;
  to: number;
}

/** One page of a list, with the requested page clamped into range. */
export function paginate<T>(items: readonly T[], requested: number, size = PAGE_SIZE): Page<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(Math.max(1, requested), totalPages);
  const start = (page - 1) * size;
  const slice = items.slice(start, start + size);
  return {
    items: slice,
    page,
    totalPages,
    total: items.length,
    from: slice.length === 0 ? 0 : start + 1,
    to: start + slice.length,
  };
}
