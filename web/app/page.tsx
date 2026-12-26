import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NextClaims } from "@/components/desk/NextClaims";
import { Trust } from "@/components/desk/Trust";
import { WaitingReview } from "@/components/desk/WaitingReview";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { ErrorPanel, Skeleton } from "@/components/ui/States";
import { DataError, listCases } from "@/lib/data";

export const metadata: Metadata = {
  title: "Desk",
  description: "The motor claims most worth opening next, why each was raised, and what waits for review. Claims are simulated.",
};

function hasClaims(): boolean {
  try {
    return listCases({ limit: 1 }).total > 0;
  } catch (error) {
    if (error instanceof DataError) return false;
    throw error;
  }
}

export default function DeskPage() {
  return (
    <>
      <PageHeader
        title="Desk"
        lede="The claims most worth a person's time, why each is here, and what waits for review. A high score is a reason to look, never a finding."
      />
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
