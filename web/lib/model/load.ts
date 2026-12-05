import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ModelBundle } from "@/lib/contracts";
import { dataDir } from "@/lib/data/load";
import { createModel, type Model } from "./score";
import { ModelBundleError } from "./validate";

const loaded = new Map<string, Model>();

function readBundleJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
  } catch (cause) {
    const missing = (cause as NodeJS.ErrnoException).code === "ENOENT";
    const hint = missing ? "; run `uv run python -m claimscope.models` or set CLAIMSCOPE_DATA_DIR" : "";
    throw new ModelBundleError(`cannot read the model bundle at ${path}${hint}`, { cause });
  }
}

/**
 * Read, validate and compile the model bundle once per path. Failing loudly is deliberate: a
 * scorer that ran on a malformed bundle would hand investigators plausible but wrong risk scores.
 * The default path honours CLAIMSCOPE_DATA_DIR exactly as lib/data does. A failed load is not
 * cached, so fixing the file and calling again works.
 */
export function loadModel(path: string = join(dataDir(), "model.json")): Model {
  const cached = loaded.get(path);
  if (cached) return cached;
  const result = ModelBundle.safeParse(readBundleJson(path));
  if (!result.success) {
    throw new ModelBundleError(`model bundle at ${path} failed validation:\n${z.prettifyError(result.error)}`);
  }
  const model = createModel(result.data);
  loaded.set(path, model);
  return model;
}
