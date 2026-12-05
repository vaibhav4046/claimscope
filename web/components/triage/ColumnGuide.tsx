const TERMS: readonly { term: string; meaning: string }[] = [
  {
    term: "Probability",
    meaning:
      "The model's estimate that the claim is one of the simulator's injected frauds, calibrated on a held-out split so that 0.20 means about one in five of such claims.",
  },
  {
    term: "Band",
    meaning: "Probability cut points: low, medium, high, critical. The number of filled steps carries the meaning as well as the word.",
  },
  {
    term: "Label",
    meaning:
      "Split conformal prediction at 90 percent coverage. Flag: only fraud is plausible. Clear: only honest is plausible. Uncertain: both are, so a person should look.",
  },
  { term: "Expected loss", meaning: "Probability times the amount claimed, in pounds. It orders the queue by money at risk rather than by likelihood alone." },
  { term: "Key scenarios", meaning: "Rules that fired on the claim, each with a documented threshold and a sentence of evidence on the case file." },
  { term: "Rank", meaning: "Position by probability within the test split. It is a prompt to look, not a finding." },
];

export function ColumnGuide() {
  return (
    <details className="mt-8 border-t border-rule pt-3 text-sm">
      <summary className="inline-block py-1 font-medium text-data underline underline-offset-2">How to read the columns</summary>
      <dl className="mt-3 grid gap-x-10 gap-y-3 md:grid-cols-2">
        {TERMS.map((entry) => (
          <div key={entry.term}>
            <dt className="font-medium text-ink">{entry.term}</dt>
            <dd className="mt-0.5 max-w-[60ch] text-ink-2">{entry.meaning}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
