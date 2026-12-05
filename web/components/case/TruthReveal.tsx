"use client";

import { useId, useState } from "react";
import type { Truth } from "@/lib/contracts";
import { humanise } from "@/lib/format";

function Answer({ truth }: { truth: Truth }) {
  return (
    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      <dt className="text-ink-3">Injected fraud</dt>
      <dd className="font-medium text-ink">{truth.isFraud ? "Yes" : "No, an honest claim"}</dd>
      <dt className="text-ink-3">Pattern</dt>
      <dd className="text-ink">{truth.typology ? humanise(truth.typology) : "None"}</dd>
      <dt className="text-ink-3">Trap cohort</dt>
      <dd className="text-ink">{truth.trap ? humanise(truth.trap) : "None"}</dd>
    </dl>
  );
}

/**
 * Ground truth exists only because the claims are simulated. It stays hidden until the reader asks,
 * so the score and the scenarios are read first, the way a real file would be.
 */
export function TruthReveal({ truth }: { truth: Truth }) {
  const [revealed, setRevealed] = useState(false);
  const answerId = useId();
  return (
    <div className="border border-dashed border-ink-3 bg-paper-2 p-4">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={revealed}
          onChange={(event) => setRevealed(event.target.checked)}
          aria-controls={answerId}
          className="mt-0.5 size-4 shrink-0 accent-ink"
        />
        <span>
          <span className="block text-sm font-medium text-ink">Reveal simulated ground truth</span>
          <span className="mt-0.5 block text-xs text-ink-3">Hidden by default. Real claims never come with this label.</span>
        </span>
      </label>
      <div id={answerId} role="status">
        {revealed ? (
          <Answer truth={truth} />
        ) : (
          <p className="mt-3 text-sm text-ink-3">The simulator knows whether it injected a fraud here. Reveal it to check the model against the answer.</p>
        )}
      </div>
    </div>
  );
}
