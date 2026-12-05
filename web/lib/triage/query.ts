/**
 * URL state of the triage queue. The page is a plain GET form, so every filter, the sort and the
 * page number live in the query string and a queue view can be shared as a link. Anything that is
 * not a known value is ignored instead of rejected, so a stale link still opens a sensible queue.
 */
import {
  BANDS,
  CLAIM_TYPES,
  CONFORMAL_LABELS,
  SCENARIO_CODES,
  SPLITS,
  TRAP_CATEGORIES,
  type Band,
  type ClaimType,
  type ConformalLabel,
  type ScenarioCode,
  type Split,
  type TrapCategory,
} from "@/lib/contracts";
import { CASE_SORTS, type CaseListQuery, type CaseSort } from "@/lib/data/case-list";

export const PAGE_SIZE = 50;
const MAX_SEARCH_LENGTH = 60;

export interface TriageState {
  split: Split;
  band?: Band;
  claimType?: ClaimType;
  conformal?: ConformalLabel;
  trap?: TrapCategory;
  scenario?: ScenarioCode;
  ringOnly: boolean;
  search: string;
  sort: CaseSort;
  order: "asc" | "desc";
  page: number;
}

type RawParams = Readonly<Record<string, string | string[] | undefined>>;

function first(params: RawParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

function oneOf<T extends string>(allowed: readonly T[], value: string | undefined): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

export function defaultOrder(sort: CaseSort): "asc" | "desc" {
  return sort === "id" ? "asc" : "desc";
}

export function parseTriageState(params: RawParams): TriageState {
  const sort = oneOf(CASE_SORTS, first(params, "sort")) ?? "risk";
  const order = oneOf(["asc", "desc"] as const, first(params, "order")) ?? defaultOrder(sort);
  const rawPage = Number(first(params, "page"));
  return {
    split: oneOf(SPLITS, first(params, "split")) ?? "test",
    band: oneOf(BANDS, first(params, "band")),
    claimType: oneOf(CLAIM_TYPES, first(params, "type")),
    conformal: oneOf(CONFORMAL_LABELS, first(params, "conformal")),
    trap: oneOf(TRAP_CATEGORIES, first(params, "trap")),
    scenario: oneOf(SCENARIO_CODES, first(params, "scenario")),
    ringOnly: first(params, "ring") === "1",
    search: (first(params, "q") ?? "").trim().slice(0, MAX_SEARCH_LENGTH),
    sort,
    order,
    page: Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1,
  };
}

export function toListQuery(state: TriageState): CaseListQuery {
  return {
    split: state.split,
    band: state.band,
    claimType: state.claimType,
    conformal: state.conformal,
    trap: state.trap,
    scenario: state.scenario,
    ringOnly: state.ringOnly || undefined,
    search: state.search || undefined,
    sort: state.sort,
    order: state.order,
    offset: (state.page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  };
}

/** Query string for a state, leaving out defaults so shared links stay short. */
export function toSearchParams(state: TriageState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.split !== "test") params.set("split", state.split);
  if (state.band) params.set("band", state.band);
  if (state.claimType) params.set("type", state.claimType);
  if (state.conformal) params.set("conformal", state.conformal);
  if (state.trap) params.set("trap", state.trap);
  if (state.scenario) params.set("scenario", state.scenario);
  if (state.ringOnly) params.set("ring", "1");
  if (state.search) params.set("q", state.search);
  if (state.sort !== "risk") params.set("sort", state.sort);
  if (state.order !== defaultOrder(state.sort)) params.set("order", state.order);
  if (state.page > 1) params.set("page", String(state.page));
  return params;
}

export function triageHref(state: TriageState): string {
  const query = toSearchParams(state).toString();
  return query ? `/triage?${query}` : "/triage";
}

/** Header click: same column flips the order, a new column starts at its natural order. */
export function sortedBy(state: TriageState, sort: CaseSort): TriageState {
  if (state.sort === sort) return { ...state, order: state.order === "asc" ? "desc" : "asc", page: 1 };
  return { ...state, sort, order: defaultOrder(sort), page: 1 };
}

export interface ActiveFilter {
  key: string;
  label: string;
  without: TriageState;
}

/** One removable chip per active filter. Split is shown only when it is not the default. */
export function activeFilters(state: TriageState, labels: Readonly<Record<string, string>>): ActiveFilter[] {
  const chips: ActiveFilter[] = [];
  const add = (key: string, label: string, without: Partial<TriageState>) =>
    chips.push({ key, label, without: { ...state, ...without, page: 1 } });
  if (state.split !== "test") add("split", `Split: ${state.split}`, { split: "test" });
  if (state.band) add("band", `Band: ${labels[state.band] ?? state.band}`, { band: undefined });
  if (state.claimType) add("type", `Type: ${labels[state.claimType] ?? state.claimType}`, { claimType: undefined });
  if (state.conformal) add("conformal", `Label: ${labels[state.conformal] ?? state.conformal}`, { conformal: undefined });
  if (state.trap) add("trap", `Trap cohort: ${labels[state.trap] ?? state.trap}`, { trap: undefined });
  if (state.scenario) add("scenario", `Scenario: ${labels[state.scenario] ?? state.scenario}`, { scenario: undefined });
  if (state.ringOnly) add("ring", "In a ring", { ringOnly: false });
  if (state.search) add("q", `Search: ${state.search}`, { search: "" });
  return chips;
}
