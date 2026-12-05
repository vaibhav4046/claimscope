/**
 * Filtering, sorting and paging over the case book, for the triage queue and the evals page.
 * The summary row deliberately leaves out ground truth, narrative text and features.
 */
import type { Band, CaseFile, ClaimType, ConformalLabel, ScenarioCode, Split, TrapCategory } from "../contracts";
import { getCases } from "./cases";

export const CASE_SORTS = ["risk", "expected_loss", "amount", "loss_date", "id"] as const;
export type CaseSort = (typeof CASE_SORTS)[number];

export interface CaseListQuery {
  split?: Split;
  claimType?: ClaimType;
  band?: Band;
  conformal?: ConformalLabel;
  trap?: TrapCategory;
  /** Keep claims where this scenario fired. */
  scenario?: ScenarioCode;
  ringOnly?: boolean;
  /** Case id prefix or case-insensitive part of the claimant name. */
  search?: string;
  sort?: CaseSort;
  order?: "asc" | "desc";
  offset?: number;
  limit?: number;
}

export interface CaseSummary {
  id: string;
  split: Split;
  claimType: ClaimType;
  lossDate: string;
  amountClaimed: number;
  claimantName: string;
  probability: number;
  band: Band;
  conformal: ConformalLabel;
  rank: number;
  expectedLoss: number;
  firedScenarios: ScenarioCode[];
  ringId: string | null;
}

export interface CaseList {
  total: number;
  items: CaseSummary[];
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const SORT_KEYS: Record<CaseSort, (c: CaseFile) => number | string> = {
  risk: (c) => c.risk.probability,
  expected_loss: (c) => c.risk.expectedLoss,
  amount: (c) => c.amountClaimed,
  loss_date: (c) => c.lossDate,
  id: (c) => c.id,
};

function matches(c: CaseFile, q: CaseListQuery): boolean {
  if (q.split !== undefined && c.split !== q.split) return false;
  if (q.claimType !== undefined && c.claimType !== q.claimType) return false;
  if (q.band !== undefined && c.risk.band !== q.band) return false;
  if (q.conformal !== undefined && c.risk.conformal !== q.conformal) return false;
  if (q.trap !== undefined && c.truth.trap !== q.trap) return false;
  if (q.ringOnly === true && c.ringId === null) return false;
  if (q.scenario !== undefined && !c.scenarios.some((s) => s.code === q.scenario && s.fired)) return false;
  if (q.search !== undefined && q.search.trim() !== "") {
    const needle = q.search.trim().toLowerCase();
    return c.id.toLowerCase().startsWith(needle) || c.claimant.name.toLowerCase().includes(needle);
  }
  return true;
}

function summarise(c: CaseFile): CaseSummary {
  return {
    id: c.id,
    split: c.split,
    claimType: c.claimType,
    lossDate: c.lossDate,
    amountClaimed: c.amountClaimed,
    claimantName: c.claimant.name,
    probability: c.risk.probability,
    band: c.risk.band,
    conformal: c.risk.conformal,
    rank: c.risk.rank,
    expectedLoss: c.risk.expectedLoss,
    firedScenarios: c.scenarios.filter((s) => s.fired).map((s) => s.code),
    ringId: c.ringId,
  };
}

function compare(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

/** Filter, sort (ties broken by id so paging is stable) and page the book. */
export function listCases(query: CaseListQuery = {}): CaseList {
  const sort = query.sort ?? "risk";
  const direction = (query.order ?? (sort === "id" ? "asc" : "desc")) === "asc" ? 1 : -1;
  const key = SORT_KEYS[sort];
  const kept = getCases().filter((c) => matches(c, query));
  kept.sort((a, b) => direction * compare(key(a), key(b)) || a.id.localeCompare(b.id));
  const limit = Math.min(Math.max(1, Math.floor(query.limit ?? DEFAULT_LIMIT)), MAX_LIMIT);
  const offset = Math.max(0, Math.floor(query.offset ?? 0));
  return { total: kept.length, items: kept.slice(offset, offset + limit).map(summarise) };
}
