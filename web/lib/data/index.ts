/**
 * Typed loaders for every artifact the app reads. All of them are synchronous and cached, so a
 * server component can call them directly. A missing or stale file throws a DataError naming it.
 */
import { z } from "zod";
import {
  AmlMetrics,
  LawChunk,
  LawMetrics,
  Live,
  Manifest,
  ModelBundle,
  ModelMetrics,
  Ring,
  Stats19Summary,
} from "../contracts";
import { EvalScorecard } from "../harness/eval/scorecard";
import { QualityReport } from "../quality/report";
import { DataError, loadArtifact } from "./load";

export { clearDataCache, dataDir, DataError } from "./load";
export { getCase, getCases } from "./cases";
export { listCases, CASE_SORTS } from "./case-list";
export type { CaseList, CaseListQuery, CaseSort, CaseSummary } from "./case-list";

const Rings = z.array(Ring);
const LawChunks = z.array(LawChunk);

export function getRings(): readonly Ring[] {
  return loadArtifact("rings.json", Rings);
}

const ringIndexes = new WeakMap<readonly Ring[], Map<string, Ring>>();

/** One ring by id through an index built once per loaded artifact, or undefined when it is not there. */
export function getRing(id: string): Ring | undefined {
  const rings = getRings();
  let index = ringIndexes.get(rings);
  if (index === undefined) {
    index = new Map(rings.map((ring) => [ring.id, ring]));
    ringIndexes.set(rings, index);
  }
  return index.get(id);
}

/** Statute chunks, used to check that a cited provision exists. */
export function getLawChunks(): readonly LawChunk[] {
  return loadArtifact("law_chunks.json", LawChunks);
}

/** The trained tree ensemble, with calibration, bands and conformal cut points. */
export function getModelBundle(): ModelBundle {
  return loadArtifact("model.json", ModelBundle);
}

export function getModelMetrics(): ModelMetrics {
  return loadArtifact("metrics_model.json", ModelMetrics);
}

export function getAmlMetrics(): AmlMetrics {
  return loadArtifact("metrics_aml.json", AmlMetrics);
}

export function getLawMetrics(): LawMetrics {
  return loadArtifact("metrics_law.json", LawMetrics);
}

export function getStats19(): Stats19Summary {
  return loadArtifact("stats19_summary.json", Stats19Summary);
}

export function getLive(): Live {
  return loadArtifact("live.json", Live);
}

export function getManifest(): Manifest {
  return loadArtifact("manifest.json", Manifest);
}

/** The Scorecard contract plus the additive keys the evaluation writes (support, injection, run). */
export function getScorecard(): EvalScorecard {
  return loadArtifact("scorecard.json", EvalScorecard);
}

/** The eval gate's last written report, or null when this build has none. */
export function getQuality(): QualityReport | null {
  try {
    return loadArtifact("quality.json", QualityReport);
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}
