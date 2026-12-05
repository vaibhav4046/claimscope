import type { Metadata } from "next";
import { Suspense } from "react";
import { LawSearch } from "@/components/law/LawSearch";
import { readQueryParam } from "@/components/law/law-input";
import { RetrievalNote } from "@/components/law/RetrievalNote";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { SheetSkeleton } from "@/components/ui/States";
import { getLawMetrics } from "@/lib/data";
import { formatDate, formatInt } from "@/lib/format";

export const metadata: Metadata = {
  title: "Law",
  description:
    "Search the UK statutes the harness cites from. BM25 keyword search over stemmed text from legislation.gov.uk; nothing is generated.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function LawContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const metrics = getLawMetrics();
  const initialQuery = readQueryParam(params.q);
  return (
    <>
      <PageHeader
        title="Law"
        lede="Searches the statute text the harness cites from, using BM25 keyword search over stemmed words. Nothing is generated: every result is a passage of an Act or regulation, with a link to its source on legislation.gov.uk."
        cells={[
          { label: "Acts and regulations", value: <span className="num">{formatInt(metrics.acts.length)}</span> },
          { label: "Passages indexed", value: <span className="num">{formatInt(metrics.chunks)}</span> },
          { label: "Index built", value: formatDate(metrics.generatedAt) },
          { label: "Method", value: "BM25 keyword search, no AI generation" },
          { label: "Basis", value: <Provenance kind="real" source="legislation.gov.uk, OGL v3.0" /> },
        ]}
      />
      <Section
        id="law-search"
        title="Search the statutes"
        caption="Describe the conduct in a few plain words. Results are ranked passages, each linking to the Act on legislation.gov.uk."
      >
        <LawSearch
          key={initialQuery}
          initialQuery={initialQuery}
          abstainScore={metrics.abstainScore}
          recallAt5={metrics.eval.recallAt5}
          acts={metrics.acts.map((act) => ({ title: act.title, chunks: act.chunks }))}
          explainer={<RetrievalNote metrics={metrics} />}
        />
      </Section>
    </>
  );
}

export default function LawPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the statute search" />}>
      <LawContent searchParams={searchParams} />
    </Suspense>
  );
}
