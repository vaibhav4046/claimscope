const PARAGRAPHS: readonly { heading: string; body: string }[] = [
  {
    heading: "What it does",
    body: "ClaimScope reads a motor claim the way a careful handler would, then writes down what it found and where each finding came from. It scores the claim, runs thirteen documented rules, checks the loss against police-recorded collisions, looks for other claims that share a phone, bank account or vehicle, screens the payee against sanctions lists and searches the statute book for the provisions that apply. It then recommends one of four things: pay, ask for more information, refer to the special investigations unit, or pass to a person. It has no way to deny a claim.",
  },
  {
    heading: "What a person still does",
    body: "A person approves every outcome. The approve, ask and override buttons on a case file record a decision in the browser and nothing else. Nothing is paid or refused by this site, and the system cannot do either.",
  },
  {
    heading: "Why not just a score",
    body: "A score says look without saying why. The report is built by fixed code from the tool results, not written by the language model, and every finding carries an evidence reference that points at a tool result. A checker re-reads the numbers, dates and ids in each finding against the result it cites. That catches a wrong figure; it does not judge whether a sentence means what the evidence means, so a handler still opens the thing it cites. When a language model is used it chooses which checks to run and may add one short note, labelled unverified. The recommendation comes from a fixed policy over the evidence, never from the model. When no model is available, a fixed playbook runs the same checks in the same order.",
  },
  {
    heading: "What it would take to use on your claims",
    body: "Replace the simulated claims with an extract in the same documented shape, retrain the model, and run the evaluations again against your own confirmed outcomes. The rule thresholds here were set by reasoning about the simulator, not fitted to anyone's fraud, so they need review against yours.",
  },
  {
    heading: "What this does not tell you",
    body: "How well it would perform on your book. Every score on this site comes from a simulator whose fraud patterns were written by the same project, so the results show that the machinery works and where it is weak. They are not an estimate of how much fraud you would catch.",
  },
];

/** The sheet for a reader who buys or runs a claims operation, in sentences rather than diagrams. */
export function PlainEnglish() {
  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <p className="max-w-[34ch] font-serif text-2xl leading-snug text-ink">
        A claims desk that shows its working and leaves the decision to a person.
      </p>
      <div className="doc-text max-w-[66ch]">
        {PARAGRAPHS.map((paragraph) => (
          <div key={paragraph.heading} className="border-t border-rule pb-5 pt-3 first:border-t-0 first:pt-0">
            <h3 className="label mb-1.5">{paragraph.heading}</h3>
            <p>{paragraph.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
