// Repository hygiene gate: no em dash anywhere, and the only Markdown files are the two listed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EM_DASH = String.fromCharCode(0x2014);
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|pdf|zip|gz|parquet|lock)$/i;
const MARKDOWN = /\.(md|mdx|markdown)$/i;
// LEARN.md is the study guide; every other piece of documentation belongs in README.md.
const ALLOWED_MARKDOWN = new Set(["README.md", "LEARN.md"]);

const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
  cwd: root,
  maxBuffer: 1 << 28,
})
  .toString("utf8")
  .split("\0")
  .filter(Boolean);

const problems = [];
for (const file of listed) {
  if (MARKDOWN.test(file) && !ALLOWED_MARKDOWN.has(file)) {
    problems.push(`${file}: only the root README.md and LEARN.md may be Markdown files`);
    continue;
  }
  if (BINARY.test(file)) continue;
  let text;
  try {
    text = readFileSync(resolve(root, file), "utf8");
  } catch {
    continue;
  }
  const index = text.indexOf(EM_DASH);
  if (index === -1) continue;
  const line = text.slice(0, index).split("\n").length;
  problems.push(`${file}:${line}: em dash found`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`style check passed (${listed.length} files)`);
