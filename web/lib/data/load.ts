/**
 * Cached, validated reads of the build artifacts.
 *
 * Server only: this module uses node:fs, so a client component that imports it fails at build time.
 * Each file is read and parsed once per process. CLAIMSCOPE_DATA_DIR overrides the directory, which
 * is how tests and local development point at web/tests/fixtures/data.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

export class DataError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DataError";
  }
}

/** Absolute directory holding the artifacts. The default is written so file tracing can see it. */
export function dataDir(): string {
  const override = process.env.CLAIMSCOPE_DATA_DIR;
  return override !== undefined && override.length > 0 ? resolve(override) : join(process.cwd(), "data");
}

const cache = new Map<string, unknown>();

function readText(file: string, path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    const message = missing
      ? `Missing data artifact ${file}: expected it at ${path}. Run the pipeline stage that writes it, or set CLAIMSCOPE_DATA_DIR.`
      : `Cannot read data artifact ${file} at ${path}: ${(error as Error).message}`;
    throw new DataError(message, { cause: error });
  }
}

/** Read, parse and validate one artifact. The schema is the contract, so a stale file fails loudly. */
export function loadArtifact<T>(file: string, schema: z.ZodType<T>): T {
  const path = join(dataDir(), file);
  const hit = cache.get(path);
  // The cache key is the absolute path, and each artifact name is always read with the same schema.
  if (hit !== undefined) return hit as T;
  let json: unknown;
  try {
    json = JSON.parse(readText(file, path));
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError(`Data artifact ${file} at ${path} is not valid JSON`, { cause: error });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new DataError(`Data artifact ${file} at ${path} does not match its contract:\n${z.prettifyError(parsed.error)}`);
  }
  cache.set(path, parsed.data);
  return parsed.data;
}

/** Forget everything read so far. Tests call this after changing CLAIMSCOPE_DATA_DIR. */
export function clearDataCache(): void {
  cache.clear();
}
