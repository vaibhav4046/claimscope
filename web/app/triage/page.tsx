import type { Metadata } from "next";
import { Suspense } from "react";
import { ActiveFilters } from "@/components/triage/ActiveFilters";
import { CaseTable } from "@/components/triage/CaseTable";
import { ColumnGuide } from "@/components/triage/ColumnGuide";
import { FilterForm } from "@/components/triage/FilterForm";
import { Pager } from "@/components/triage/Pager";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { EmptyState, ErrorPanel, SheetSkeleton } from "@/components/ui/States";
import { DataError, listCases } from "@/lib/data";
import { formatInt } from "@/lib/format";
import { PAGE_SIZE, parseTriageState, toListQuery } from "@/lib/triage/query";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Triage queue",
  description: "Simulated motor claims ranked by estimated fraud probability, with filters for band, claim type, conformal label and trap cohort.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function TriageContent({ searchParams }: { searchParams: SearchParams }) {
  const state = parseTriageState(await searchParams);
  let result;
  try {
    result = listCases(toListQuery(state));
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return (
      <div className="page-frame pt-14">
        <ErrorPanel title="The claims book is not in this build">
          The queue reads cases.json, which the model stage writes. Run <code>uv run python -m claimscope.models</code> in the
          pipeline folder, then reload.
        </ErrorPanel>
      </div>
    );
  }
  const first = result.total === 0 ? 0 : (state.page - 1) * PAGE_SIZE + 1;
  const last = Math.min(state.page * PAGE_SIZE, result.total);
  return (
    <>
      <PageHeader
        title="Triage"
        lede="Claims ranked by the model's estimated probability of fraud, so the first hour of a shift goes to the cases most worth a person's time. A high rank is a prompt to look, never a finding."
        cells={[
          { label: "Claims in view", value: <span className="num">{formatInt(result.total)}</span> },
          { label: "Split", value: state.split === "test" ? "Test split, ranks apply" : `${state.split} split` },
          {
            label: "Basis",
            value: (
              <span className="flex flex-wrap gap-1.5">
                <Provenance kind="simulated" />
                <Provenance kind="model" />
              </span>
            ),
          },
          { label: "Decision", value: "A person opens, decides and approves" },
        ]}
      />
      <div className="page-frame mt-8">
        <FilterForm state={state} />
        <ActiveFilters state={state} />
        <p role="status" className="mt-5 text-sm text-ink-2">
          {result.total === 0 ? "No claims match these filters." : (
            <>
              Showing <span className="num">{formatInt(first)}</span> to <span className="num">{formatInt(last)}</span> of{" "}
              <span className="num">{formatInt(result.total)}</span> claims
            </>
          )}
        </p>
        <div className="mt-3">
          {result.total === 0 ? (
            <EmptyState
              title="Nothing matches that combination"
              action={
                <Link href="/triage" className="btn">
                  Reset filters
                </Link>
              }
            >
              Try removing one filter. The trap cohort and scenario filters only keep claims where that simulated condition
              holds, so combining several can empty the queue.
            </EmptyState>
          ) : (
            <CaseTable items={result.items} state={state} />
          )}
        </div>
        {result.total > 0 ? <Pager state={state} total={result.total} /> : null}
        <ColumnGuide />
      </div>
    </>
  );
}

export default function TriagePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the triage queue" />}>
      <TriageContent searchParams={searchParams} />
    </Suspense>
  );
}
