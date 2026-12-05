/**
 * Writes the synthetic fixture set. Usage: tsx scripts/make-fixtures.ts [outputDir]
 * The default directory is tests/fixtures/data. Exits non-zero with the contract errors on failure.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { generateFixtures } from "./fixtures/generate";

function main(): void {
  const outDir = resolve(process.argv[2] ?? join(__dirname, "..", "tests", "fixtures", "data"));
  const files = generateFixtures();
  mkdirSync(outDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(outDir, name), text);
  console.log(`wrote ${Object.keys(files).length} files to ${outDir}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
