/**
 * The harness depends on the model, AML and law libraries only through the three function types in
 * contracts/tools.ts. This adapter is the single place that names them, so tests inject fakes and
 * the real wiring (real-deps.ts) can change without touching a tool.
 */
import type { ScoreFeaturesFn, ScreenNameFn, SearchLawFn } from "../contracts";

export interface HarnessDeps {
  readonly scoreFeatures: ScoreFeaturesFn;
  readonly screenName: ScreenNameFn;
  readonly searchLaw: SearchLawFn;
}

/** Raised when a library the harness needs cannot be loaded. The message names the library. */
export class DepsUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DepsUnavailableError";
  }
}
