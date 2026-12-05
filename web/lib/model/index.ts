import type { ScoreFeaturesFn } from "@/lib/contracts";
import { loadModel } from "./load";

/** Score a feature vector with the bundle in the data directory. The bundle loads on first use. */
export const scoreFeatures: ScoreFeaturesFn = (features) => loadModel().score(features);

export { loadModel } from "./load";
export { createModel, FeatureVectorError, NEGLIGIBLE_CONTRIBUTION } from "./score";
export type { Model } from "./score";
export { ModelBundleError } from "./validate";
