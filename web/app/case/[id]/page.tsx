import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CaseSheet, type CaseSheetProps } from "@/components/case/CaseSheet";
import { ErrorPanel, SheetSkeleton } from "@/components/ui/States";
import { DataError, getCase, getRing, getStats19 } from "@/lib/data";
import { getFeatureSpecs } from "@/lib/case/specs";
import { resolveLlm } from "@/lib/harness/llm-config";

type Params = Promise<{ id: string }>;

const CASE_ID = /^CLM-\d{6}$/;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Case ${id}`,
    description: `Case file for simulated claim ${id}: scenarios, score, evidence, ring and sanctions screening, with an investigator that cites its evidence.`,
  };
}

/** Everything the sheet reads, or null when an artifact is missing. An unknown id is a 404. */
function loadSheet(id: string): Omit<CaseSheetProps, "llmReady"> | null {
  if (!CASE_ID.test(id)) notFound();
  try {
    const c = getCase(id);
    if (c === undefined) notFound();
    const ring = c.ringId ? (getRing(c.ringId) ?? null) : null;
    return { c, stats: getStats19(), ring, specs: getFeatureSpecs() };
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}

async function CaseContent({ params }: { params: Params }) {
  const { id } = await params;
  const sheet = loadSheet(id);
  if (sheet === null) {
    return (
      <div className="page-frame pt-14">
        <ErrorPanel title="This case file is not in the build">
          A data file this page reads is missing or no longer matches its contract. Run the pipeline stages that write the claims
          book, then reload.
        </ErrorPanel>
      </div>
    );
  }
  const llmReady = (await resolveLlm()).kind === "ready";
  return <CaseSheet {...sheet} llmReady={llmReady} />;
}

export default function CasePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the case file" />}>
      <CaseContent params={params} />
    </Suspense>
  );
}
