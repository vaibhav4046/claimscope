import { readFileSync } from "node:fs";
import { z } from "zod";
import { ScreenRequest } from "@/lib/contracts";
import { loadSanctions, screenName } from "./index";

/**
 * Latency probe run by the Python benchmark: `tsx lib/aml/latency-probe.ts <queries.json>`.
 * Prints one JSON line. The first screen call builds the inverted index and is reported
 * separately as coldStartMs; the timed queries start after it and include any JIT warm-up.
 */
function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function main(): void {
  const queriesPath = process.argv[2];
  if (!queriesPath) throw new Error("usage: latency-probe.ts <queries.json>");
  const requests = z.array(ScreenRequest).min(1).parse(JSON.parse(readFileSync(queriesPath, "utf8")));

  const loadStart = performance.now();
  loadSanctions();
  const loadMs = performance.now() - loadStart;

  const coldStart = performance.now();
  screenName(requests[0]);
  const coldStartMs = performance.now() - coldStart;

  const durations = requests.map((request) => {
    const start = performance.now();
    screenName(request);
    return performance.now() - start;
  });
  const sorted = [...durations].sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      queries: requests.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      loadMs,
      coldStartMs,
    }),
  );
}

main();
