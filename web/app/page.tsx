import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Findings } from "@/components/desk/Findings";
import { NextClaims } from "@/components/desk/NextClaims";
import { Trust } from "@/components/desk/Trust";
import { WaitingReview } from "@/components/desk/WaitingReview";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { ErrorPanel, Skeleton } from "@/components/ui/States";
import { DataError, getModelMetrics, getQuality, listCases } from "@/lib/data";

export const metadata: Metadata = {
  title: "Desk",
  description: "Which motor claim to check first, the evidence why, and a person who decides. Measured on simulated claims.",
};

function hasClaims(): boolean {
  try {
    return listCases({ limit: 1 }).total > 0;
  } catch (error) {
    if (error instanceof DataError) return false;
    throw error;
  }
}

function loadMetrics() {
  try {
    return getModelMetrics();
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}

export default function DeskPage() {
  const metrics = loadMetrics();
  return (
    <>
      <PageHeader
        title="Desk"
        lede="A claims handler has more motor claims than time. Some are fraud, most are honest, and a wrong accusation hurts a real customer. This desk ranks which to check first, shows the evidence, and leaves the decision to a person."
      />
      {metrics === null ? null : (
        <Section id="found" title="What was measured" spacing="tight" caption="On simulated claims with fraud planted by this project. Not a real fraud rate." aside={<Provenance kind="simulated" />}>
          <Findings metrics={metrics} quality={getQuality()} />
        </Section>
      )}
      <Section id="next" title="Open next" spacing="tight" caption="The highest fraud probabilities among the 2024 test claims." aside={<Provenance kind="simulated" />}>
        {hasClaims() ? (
          <>
            <NextClaims />
            <p className="mt-4 text-sm">
              <Link href="/triage" className="btn">
                Open the full triage queue
              </Link>
            </p>
          </>
        ) : (
          <ErrorPanel title="The claims book is not in this build">
            Run <code>uv run python -m claimscope.models</code> in the pipeline folder, then reload.
          </ErrorPanel>
        )}
      </Section>

      <Section id="review" title="Waiting for review">
        <Suspense fallback={<Skeleton className="h-5 w-72" />}>
          <WaitingReview />
        </Suspense>
      </Section>

      <Section id="trust" title="How far to trust it" caption="Each measure beside the plainest way to do the same job.">
        <Trust />
      </Section>

      <Section id="background" title="Background" className="mb-20">
        <p className="max-w-[70ch] text-sm text-ink-2">
          The claims are placed on real police-recorded collisions and screened against the public sanctions lists.{" "}
          <Link href="/context">See the road and sanctions data</Link>
        </p>
      </Section>
    </>
  );
}
