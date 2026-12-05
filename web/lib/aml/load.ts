import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { SanctionsData } from "./config";

const DEFAULT_PATH = join(process.cwd(), "data", "sanctions_index.json");
const loaded = new Map<string, SanctionsData>();

/**
 * Read and validate the sanctions index once per process. Failing loudly here is deliberate:
 * a screening service that silently runs on an empty or malformed list would clear everyone.
 */
export function loadSanctions(path: string = DEFAULT_PATH): SanctionsData {
  const cached = loaded.get(path);
  if (cached) return cached;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
  } catch (cause) {
    throw new Error(`cannot read the sanctions index at ${path}`, { cause });
  }
  const result = SanctionsData.safeParse(parsedJson);
  if (!result.success) {
    throw new Error(`sanctions index failed validation:\n${z.prettifyError(result.error)}`);
  }
  loaded.set(path, result.data);
  return result.data;
}
