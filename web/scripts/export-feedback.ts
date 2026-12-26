/**
 * pnpm feedback:export: add the accepted items of the review queue to evals/feedback_cases.json.
 * Review the diff, run pnpm eval:gate, then commit. Nothing changes the code by itself.
 *
 *   CLAIMSCOPE_FEEDBACK_DIR=/path/to/queue pnpm feedback:export
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { casesFrom, mergeCases } from "../lib/feedback/export";
import { feedbackDir, fileStore } from "../lib/feedback/store";
import { FeedbackCases } from "../lib/quality/feedback-cases";

const PATH = join(process.cwd(), "evals", "feedback_cases.json");

const dir = feedbackDir();
if (dir === null) {
  console.error("set CLAIMSCOPE_FEEDBACK_DIR to the review queue directory");
  process.exit(1);
}
const existing = FeedbackCases.parse(JSON.parse(readFileSync(PATH, "utf8")));
const merged = mergeCases(existing, casesFrom(fileStore(dir).list()));
writeFileSync(PATH, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
console.log(`${merged.length} eval case(s) (${merged.length - existing.length} new) in ${PATH}`);
