import type { LawHit } from "./law";
import type { ScoreResult } from "./model";
import type { ScreenRequest, ScreenResult } from "./aml";

/** Pure function signatures that the harness tools wrap. Libraries implement them. */
export type ScoreFeaturesFn = (features: Readonly<Record<string, number>>) => ScoreResult;
export type ScreenNameFn = (request: ScreenRequest) => ScreenResult;
export type SearchLawFn = (query: string, k?: number) => LawHit[];
