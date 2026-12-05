import type { RunInfo } from "@/lib/harness/eval/scorecard";

export interface Notice {
  lead: string;
  text: string;
}

/**
 * Says what the scorecard was built from when that is not the shipped artifacts. A scorecard from the
 * test fixtures or the reference libraries tests the harness code and says nothing about the shipped
 * model, sanctions list or statute corpus. A scorecard that names no run is flagged too, because
 * then nothing says which it is.
 */
export function runNotice(run: RunInfo | undefined): Notice | null {
  if (run === undefined) {
    return {
      lead: "Unknown provenance. ",
      text: "This scorecard does not record what it was built from, so it cannot be told apart from a fixture run. Re-run pnpm eval to stamp it.",
    };
  }
  const parts: string[] = [];
  if (run.libraries === "reference") parts.push("the simple reference libraries for sanctions and statute search, not the shipped ones");
  if (run.customDataDir) parts.push("a data directory other than web/data");
  if (parts.length === 0) return null;
  return {
    lead: "Not the shipped artifacts. ",
    text: `This scorecard was built with ${parts.join(" and ")}. It tests the harness code and says nothing about the shipped model, sanctions index or statute corpus.`,
  };
}

export function RunNotice({ run }: { run: RunInfo | undefined }) {
  const notice = runNotice(run);
  if (notice === null) return null;
  return (
    <p role="note" className="max-w-[70ch] border-y border-ink py-3 text-sm text-ink">
      <strong className="font-semibold">{notice.lead}</strong>
      {notice.text}
    </p>
  );
}
