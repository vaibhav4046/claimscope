import type { Metadata } from "next";
import { Suspense } from "react";
import { EvalsBody } from "@/components/evals/EvalsBody";
import { SheetSkeleton } from "@/components/ui/States";
import { DataError, getAmlMetrics, getLawMetrics, getModelMetrics, getQuality, getScorecard } from "@/lib/data";

export const metadata: Metadata = {
  title: "Evals",
  description:
    "How the ClaimScope harness and detection models score on simulated claims and trap cases, with AML screening and statute retrieval benchmarks. Benchmark numbers, not a real-world fraud rate.",
};

/**
 * A missing or stale artifact becomes null so that section can say how to rebuild it while the rest
 * of the sheet still renders. Anything other than a data error is a bug and is left to throw.
 */
function attempt<T>(load: () => T): T | null {
  try {
    return load();
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}

function EvalsContent() {
  return (
    <EvalsBody
      scorecard={attempt(getScorecard)}
      models={attempt(getModelMetrics)}
      aml={attempt(getAmlMetrics)}
      law={attempt(getLawMetrics)}
      quality={getQuality()}
    />
  );
}

export default function EvalsPage() {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading evals" />}>
      <EvalsContent />
    </Suspense>
  );
}
