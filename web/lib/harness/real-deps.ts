/**
 * The real libraries behind the three function types. Each one is imported on first use, so a
 * request that never needs a library does not pay for loading it.
 *
 *   screenName   web/lib/aml (sanctions index in web/data, whatever CLAIMSCOPE_DATA_DIR says)
 *   searchLaw    web/lib/law, reading the statute corpus from the data directory
 *   scoreFeatures  web/lib/model, which loads model.json from the data directory
 */
import { dataDir } from "../data";
import { DepsUnavailableError, type HarnessDeps } from "./deps";

async function loadScreener(): Promise<HarnessDeps["screenName"]> {
  try {
    const { screenName, loadSanctions } = await import("../aml");
    loadSanctions();
    return screenName;
  } catch (error) {
    throw new DepsUnavailableError(`the sanctions screening library (web/lib/aml) is not usable: ${String(error)}`, { cause: error });
  }
}

async function loadLawSearch(): Promise<HarnessDeps["searchLaw"]> {
  try {
    const { loadLaw } = await import("../law");
    const { searchData } = await import("../law/search");
    const corpus = loadLaw(dataDir());
    return (query, k = 5) => searchData(corpus, query, k).hits;
  } catch (error) {
    throw new DepsUnavailableError(`the statute search library (web/lib/law) is not usable: ${String(error)}`, { cause: error });
  }
}

async function loadScorer(): Promise<HarnessDeps["scoreFeatures"]> {
  try {
    const { scoreFeatures, loadModel } = await import("../model");
    loadModel();
    return scoreFeatures;
  } catch (error) {
    throw new DepsUnavailableError(`the claim scoring model (web/lib/model) is not usable: ${String(error)}`, { cause: error });
  }
}

export async function loadRealDeps(): Promise<HarnessDeps> {
  const [screenName, searchLaw, scoreFeatures] = await Promise.all([loadScreener(), loadLawSearch(), loadScorer()]);
  return { screenName, searchLaw, scoreFeatures };
}
