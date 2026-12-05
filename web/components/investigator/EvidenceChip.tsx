"use client";

import type { MouseEvent } from "react";

/**
 * A citation such as E3. It links to the trace row that produced the evidence and moves focus
 * there, so a keyboard or screen reader user lands on the row and not only near it. If the trace
 * is not on the page the link falls back to a plain hash link.
 */
export function EvidenceChip({ id }: { id: string }) {
  const targetId = `evidence-${id}`;

  function goToEvidence(event: MouseEvent<HTMLAnchorElement>) {
    const target = document.getElementById(targetId);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ block: "center" });
    target.focus({ preventScroll: true });
  }

  return (
    <a
      href={`#${targetId}`}
      onClick={goToEvidence}
      aria-label={`Evidence ${id}, show in the trace`}
      className="tag num min-h-7 min-w-9 justify-center border-data px-2 text-data no-underline hover:bg-data-wash"
    >
      {id}
    </a>
  );
}
