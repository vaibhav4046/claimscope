import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-rule-strong bg-paper-2">
      <div className="page-frame grid gap-8 py-10 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <p className="font-serif text-lg leading-snug text-ink">
            Every claim, claimant, payee, address and phone number here is simulated. The collisions, sanctions lists and
            statutes are real public data.
          </p>
          <p className="max-w-[66ch] text-sm text-ink-2">
            The system ranks and explains. It never pays or declines a claim: a person approves every outcome. Scores are
            a benchmark on patterns the simulator injected, not a measured fraud rate.
          </p>
        </div>
        <div className="space-y-2 text-sm text-ink-2 md:justify-self-end md:text-end">
          <p>
            <Link href="/method">Sources, licences and limits</Link>
          </p>
          <p>Contains public sector information licensed under the Open Government Licence v3.0.</p>
          <p>No cookies, no analytics, no tracking scripts.</p>
        </div>
      </div>
    </footer>
  );
}
