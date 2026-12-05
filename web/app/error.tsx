"use client";

import { useEffect } from "react";
import { ErrorPanel } from "@/components/ui/States";

/** Boundary for every sheet. The digest lets the person quote the failure without a stack trace. */
export default function SheetError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("sheet failed to render", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="page-frame pt-14">
      <ErrorPanel
        title="This sheet could not be drawn"
        action={
          <button type="button" className="btn" onClick={reset}>
            Try again
          </button>
        }
      >
        The data for this page failed to load or render. Nothing was changed. If it keeps failing, quote reference{" "}
        <code>{error.digest ?? "none"}</code>.
      </ErrorPanel>
    </div>
  );
}
