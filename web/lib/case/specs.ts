import { ModelBundle, type FeatureSpec } from "@/lib/contracts";
import { DataError } from "@/lib/data";
import { loadArtifact } from "@/lib/data/load";

/**
 * Feature names and one-line descriptions from the model bundle, for the what-if panel. The bundle
 * also holds every tree, so only the feature list leaves this function. Returns undefined when the
 * bundle has not been built, and the panel then falls back to readable versions of the raw names.
 */
export function getFeatureSpecs(): readonly FeatureSpec[] | undefined {
  try {
    return loadArtifact("model.json", ModelBundle).features;
  } catch (error) {
    if (error instanceof DataError) return undefined;
    throw error;
  }
}
