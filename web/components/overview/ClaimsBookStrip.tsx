import Link from "next/link";
import type { ReactNode } from "react";
import type { ModelMetrics } from "@/lib/contracts";
import { Provenance } from "@/components/ui/Provenance";
import { formatDate, formatInt, formatPercent } from "@/lib/format";

/*
 * Full-bleed ruled strip: the headline numbers of the simulated claims book.
 * Importers: app/page.tsx. Input: ModelMetrics["dataset"] (written by the model stage, simulated claims).
 */
const SPLIT_LABELS = { train: "Train", valid: "Validation", test: "Test" } as const;

function Figure({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className="border-t border-rule-strong pt-3 sm:border-t-0 sm:border-l sm:pl-5 sm:first:border-l-0 sm:first:pl-0">
      <dt className="label">{label}</dt>
      <dd className="mt-1">
        <span className="num text-2xl font-medium leading-none text-ink">{value}</span>
        <span className="mt-1.5 block text-xs text-ink-3">{note}</span>
      </dd>
    </div>
  );
}

function SplitTable({ dataset }: { dataset: ModelMetrics["dataset"] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Simulated claims by split and loss date">
      <table className="ledger">
        <caption className="label pb-1.5">Splits by loss date</caption>
        <thead>
          <tr>
            <th scope="col">Split</th>
            <th scope="col">Loss dates</th>
            <th scope="col" className="is-num">
              Claims
            </th>
            <th scope="col" className="is-num">
              Fraud rate
            </th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(SPLIT_LABELS) as (keyof typeof SPLIT_LABELS)[]).map((key) => {
            const split = dataset.splits[key];
            return (
              <tr key={key}>
                <td>{SPLIT_LABELS[key]}</td>
                <td className="num">
                  {formatDate(split.from)} to {formatDate(split.to)}
                </td>
                <td className="num is-num">{formatInt(split.n)}</td>
                <td className="num is-num">{formatPercent(split.fraudRate)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ClaimsBookStrip({ dataset }: { dataset: ModelMetrics["dataset"] }) {
  const { train, test } = dataset.splits;
  return (
    <section aria-labelledby="claims-book-title" className="mt-20 border-y border-rule-strong bg-paper-2">
      <div className="page-frame py-10">
        <div className="grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <div>
            <Provenance kind="simulated" source="claims simulator" />
            <h2 id="claims-book-title" className="section-title mt-3">
              The claims book is simulated
            </h2>
            <p className="mt-2 max-w-[52ch] text-sm text-ink-2">
              Every claim, claimant and payee is generated. The fraud rate is injected by the simulator, so a score on
              these claims is a benchmark on patterns we planted, not a real-world fraud rate.{" "}
              <Link href="/evals">See how the harness is scored</Link>.
            </p>
          </div>
          <div>
            <dl className="grid gap-x-5 gap-y-5 sm:grid-cols-4">
              <Figure label="Claims" value={formatInt(dataset.claims)} note="simulated motor claims" />
              <Figure label="Fraud base rate" value={formatPercent(dataset.fraudRate)} note="injected, not observed" />
              <Figure label="Model features" value={formatInt(dataset.features)} note="numeric inputs per claim" />
              <Figure label="Trap cases" value={formatInt(dataset.trapCases)} note="adversarial and edge cases" />
            </dl>
            <div className="mt-7">
              <SplitTable dataset={dataset} />
              <p className="mt-2 text-xs text-ink-3">
                Loss dates run from {formatDate(train.from)} to {formatDate(test.to)}. Splits are cut by date, so the
                test split is later than anything the models trained on.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
