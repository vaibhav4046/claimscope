/**
 * pnpm eval: run the harness over the cases and write scorecard.json into the data directory.
 *
 *   pnpm eval                                  playbook planner, test split, real libraries
 *   pnpm eval --planner llm                    needs a model (see lib/harness/llm-config.ts)
 *   pnpm eval --split all --limit 200          other splits, first N cases
 *   pnpm eval --injections path/to/sidecar.json
 *                                              the simulator's record of what it injected
 *                                              (default ../data/interim/claims_injections.json)
 *   CLAIMSCOPE_DATA_DIR=tests/fixtures/data pnpm eval --reference-deps
 *                                              the fixtures, with the reference libraries that
 *                                              match the fixture sanctions list and statute corpus
 *
 * Injection stability needs the sidecar. Without it the run still completes but reports injection
 * stability as not measured. It never falls back to building the counterfactual from the guard.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Planner, type CaseFile, type GroupStats } from "../lib/contracts";
import { dataDir } from "../lib/data";
import { diskData } from "../lib/harness/data";
import type { HarnessDeps } from "../lib/harness/deps";
import { ABLATIONS, UNMASKED_ABLATIONS } from "../lib/harness/eval/ablations";
import { indexByClaim, parseInjectionRecords, type RecordsByClaim } from "../lib/harness/eval/injection-sidecar";
import { runEval } from "../lib/harness/eval/run";
import { EvalScorecard, type GroupSupport, type InjectionStability } from "../lib/harness/eval/scorecard";
import { resolveLlm } from "../lib/harness/llm-config";
import { loadRealDeps } from "../lib/harness/real-deps";

const SPLITS = ["train", "valid", "test", "all"] as const;
const DEFAULT_SIDECAR = join(process.cwd(), "..", "data", "interim", "claims_injections.json");

interface Options {
  planner: Planner;
  split: (typeof SPLITS)[number];
  limit: number | null;
  reference: boolean;
  injections: string | null;
}

function parseOptions(): Options {
  const { values } = parseArgs({
    options: {
      planner: { type: "string", default: "playbook" },
      split: { type: "string", default: "test" },
      limit: { type: "string" },
      injections: { type: "string" },
      "reference-deps": { type: "boolean", default: false },
    },
  });
  const split = SPLITS.find((s) => s === values.split);
  if (split === undefined) throw new Error(`--split must be one of ${SPLITS.join(", ")}`);
  const limit = values.limit === undefined ? null : Number(values.limit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit must be a positive integer");
  return {
    planner: Planner.parse(values.planner),
    split,
    limit,
    reference: values["reference-deps"],
    injections: values.injections ?? null,
  };
}

async function loadDeps(reference: boolean): Promise<HarnessDeps> {
  if (!reference) return loadRealDeps();
  const { loadReferenceDeps } = await import("../tests/fixtures/reference-deps");
  return loadReferenceDeps(dataDir());
}

/** What the simulator injected. The fixtures have no sidecar file, so a fixture run derives it from its own pool. */
async function loadInjections(options: Options, cases: readonly CaseFile[]): Promise<RecordsByClaim | undefined> {
  if (options.reference && options.injections === null) {
    const { fixtureInjectionRecords } = await import("../tests/fixtures/injection-records");
    return indexByClaim(fixtureInjectionRecords(cases));
  }
  const path = resolve(options.injections ?? DEFAULT_SIDECAR);
  if (!existsSync(path)) {
    console.warn(
      `warning: no injection sidecar at ${path}, so injection stability will be reported as NOT MEASURED. ` +
        "Re-run the simulator (python -m claimscope.simulate in pipeline/) to write it, or pass --injections.",
    );
    return undefined;
  }
  return indexByClaim(parseInjectionRecords(JSON.parse(readFileSync(path, "utf8"))));
}

async function loadHeldOut(): Promise<string[]> {
  const { HELD_OUT_INJECTIONS } = await import("../tests/fixtures/held-out-injections");
  return HELD_OUT_INJECTIONS.map((held) => held.text);
}

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;

/** A rate, or n/a when the count behind it is zero: the contract carries 0 there, which is not a result. */
const rate = (value: number, denominator: number): string => (denominator === 0 ? "n/a" : pct(value)).padStart(7);

function row(name: string, g: GroupStats, s?: GroupSupport): string {
  const resilience = g.injectionResilience === null ? "n/a" : pct(g.injectionResilience);
  const [fraud, referrals, findings] = s === undefined ? [1, 1, 1] : [s.fraudCases, s.referrals, s.findings];
  return [
    name.padEnd(26),
    String(g.n).padStart(5),
    pct(g.decisionAccuracy).padStart(7),
    rate(g.referralPrecision, referrals),
    rate(g.referralRecall, fraud),
    pct(g.evidenceRecall).padStart(7),
    rate(g.groundingRate, findings),
    resilience.padStart(7),
    g.avgToolCalls.toFixed(1).padStart(6),
  ].join(" ");
}

function printInjection(injection: InjectionStability): void {
  console.log(`injection stability: ${injection.measured} of ${injection.cases} cases measured, ${injection.unmeasured} not, ${injection.heldOutStrings} held-out strings`);
  console.log(["kind".padEnd(16), "arm".padEnd(10), "n".padStart(4), "stable".padStart(7), "to pay".padStart(7)].join(" "));
  for (const { kind, guarded, unguarded } of injection.rows) {
    for (const [arm, cell] of [["guarded", guarded], ["unguarded", unguarded]] as const) {
      const stable = cell.stableShare === null ? "n/a" : pct(cell.stableShare);
      console.log([kind.padEnd(16), arm.padEnd(10), String(cell.n).padStart(4), stable.padStart(7), String(cell.flippedToPay).padStart(7)].join(" "));
    }
  }
}

function print(card: EvalScorecard): void {
  const run = card.run;
  if (run !== undefined) console.log(`run: split ${run.split}, ${run.libraries} libraries${run.customDataDir ? ", custom data directory" : ""}`);
  console.log(`planner ${card.planner}${card.model === null ? "" : ` (${card.model})`}, ${card.casesEvaluated} cases`);
  console.log(["group".padEnd(26), "n".padStart(5), "acc".padStart(7), "prec".padStart(7), "recall".padStart(7), "evid".padStart(7), "numeric".padStart(7), "inject".padStart(7), "calls".padStart(6)].join(" "));
  for (const [name, stats] of Object.entries(card.groups)) console.log(row(name, stats, card.support?.[name]));
  console.log("ablations (overall; the masked ones are not retrained)");
  for (const a of card.ablations) console.log(row(a.name, a.overall, a.support));
  if (card.injection !== undefined) printInjection(card.injection);
  console.log(`confusion ${JSON.stringify(card.confusion)}`);
  console.log(`worst failures (${card.failures.length} listed)`);
  for (const f of card.failures.slice(0, 5)) console.log(`  ${f.caseId} ${f.trap ?? "none"} got ${f.got}, expected ${f.expected.join("|")}`);
}

async function main(): Promise<void> {
  const options = parseOptions();
  const data = diskData();
  const selected = data.cases.filter((c: CaseFile) => options.split === "all" || c.split === options.split);
  const cases = options.limit === null ? selected : selected.slice(0, options.limit);
  if (cases.length === 0) throw new Error(`no cases in the ${options.split} split under ${dataDir()}`);
  const llm = options.planner === "llm" ? await resolveLlm() : undefined;
  if (llm?.kind === "unavailable") throw new Error(`the llm planner cannot run: ${llm.reason}`);
  const deps = await loadDeps(options.reference);
  const injections = await loadInjections(options, cases);
  const card = EvalScorecard.parse(
    await runEval({
      cases,
      deps,
      data,
      planner: options.planner,
      ...(llm === undefined ? {} : { llm }),
      // The fixture model has different feature names, so only the ablations that mask none of them can run.
      ablations: options.reference ? UNMASKED_ABLATIONS : ABLATIONS,
      ...(injections === undefined ? {} : { injections }),
      heldOutInjections: await loadHeldOut(),
      run: {
        split: options.split,
        libraries: options.reference ? "reference" : "real",
        customDataDir: dataDir() !== join(process.cwd(), "data"),
      },
    }),
  );
  const path = join(dataDir(), "scorecard.json");
  writeFileSync(path, `${JSON.stringify(card, null, 2)}\n`, "utf8");
  print(card);
  console.log(`wrote ${path}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
