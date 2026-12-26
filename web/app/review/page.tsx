import type { Metadata } from "next";
import { ReviewQueue } from "@/components/review/ReviewQueue";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = {
  title: "Review queue",
  description: "Corrections and decisions sent by investigators, waiting for a reviewer to accept or reject.",
};

export default function ReviewPage() {
  return (
    <>
      <PageHeader
        title="Review"
        lede="Corrections and decisions from investigators. An accepted item becomes an eval case, and the eval gate counts whether the harness now gets it right. Nothing changes the code by itself."
      />
      <div className="page-frame mb-20 mt-10">
        <ReviewQueue />
      </div>
    </>
  );
}
