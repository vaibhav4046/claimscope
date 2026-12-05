import Link from "next/link";
import type { ReactNode } from "react";

/*
 * Closing strip: three ruled columns that hand the reader on to the other sheets, with the links
 * woven into the sentences. Importers: app/page.tsx. Static copy, no data.
 */
function Step({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="border-t border-ink pt-3">
      <p className="label">{label}</p>
      <p className="mt-2 max-w-[44ch] text-base text-ink-2">{children}</p>
    </li>
  );
}

export function NextSteps() {
  return (
    <ol aria-label="Where to go next" className="grid gap-x-10 gap-y-8 md:grid-cols-3">
      <Step label="Claims">
        <Link href="/triage">Open the triage queue</Link> to read the simulated claims in risk order, or{" "}
        <Link href="/network">follow a ring</Link> of claims that share a phone, bank account or address.
      </Step>
      <Step label="Names and law">
        <Link href="/screen">Screen a payee name</Link> against the two lists above, or{" "}
        <Link href="/law">search the statutes</Link> a recommendation may cite.
      </Step>
      <Step label="Scores and limits">
        <Link href="/evals">See how the harness is scored</Link> on trap cases, then read the sources, licences and
        honest caveats on the <Link href="/method">Method sheet</Link>.
      </Step>
    </ol>
  );
}
