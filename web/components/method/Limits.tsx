import { DEFAULT_LIMITS } from "@/lib/harness/constants";

const GUARDRAILS: readonly string[] = [
  "The narrative, the documents, and every name, place and vehicle field reach the planner only as quoted data. Sentences that read like commands are flagged, shown and never followed.",
  "A fixed policy owns the decision. The checker requires the recommendation to equal what the policy derives from the evidence. A model may choose which checks to run, but not the outcome; the one allowed difference is passing a claim to a person where the policy says pay and the evidence is incomplete.",
  "The report is built by fixed code from the tool results. A language model's words appear only as one short plain-text line headed Model note (unverified), in its own block, and never count as a finding.",
  "Every finding is a statement the builder derives from the evidence, with an evidence reference that exists. A checker re-reads its numbers, dates and ids against the cited evidence (numeric grounding). That catches a wrong figure; it does not judge whether a sentence means what the evidence means.",
  "A law citation must be a provision that the statute search returned in this run, with fixed explanation text, and it must exist in the statute corpus.",
  "The only recommendations are pay, ask for information, refer to the special investigations unit, or pass to a person. Deny is not available.",
  "A referral needs at least two strong signal families. They read different evidence but are partly correlated, because the model and the rules read the same claim data, so two of them corroborate less than two independent sources would.",
  "A ring held together only by a shared address or repairer, and a name match with a different birth year or country, never count as strong.",
  "A confirmed sanctions hit goes to a person.",
  `Step and tool budgets (${DEFAULT_LIMITS.maxTotalSteps} steps and ${DEFAULT_LIMITS.maxTotalToolCalls} tool calls across all planners), schema checks on every call and loop detection bound the run. A cancelled request stops further steps. On failure it escalates to a person.`,
  "The language-model planner is rate limited per address, capped per day and limited in output length.",
  "Approval by a person is always required.",
];

const LIMITS: readonly { lead: string; body: string }[] = [
  {
    lead: "The simulator defines the fraud.",
    body: "Scores benchmark the detection stack on patterns the project injected. They are not a fraud rate, and a model that finds injected patterns may miss real ones.",
  },
  {
    lead: "Weak numbers are shown as weak.",
    body: "Where a metric is poor, such as recall on a fraud pattern the model never saw in training, the Evals sheet says so rather than leaving it out.",
  },
  {
    lead: "No collision record is weak evidence.",
    body: "STATS19 lists collisions with injuries that police recorded. For damage-only claims an empty lookup tells you almost nothing, so the rule fires only for injury claims that assert police attendance.",
  },
  {
    lead: "A name match is not an identity.",
    body: "Sanctions screening scores how alike two names are. A hit means a person should compare the entry with the claimant, not that the claimant is listed.",
  },
  {
    lead: "Conformal labels assume steady data.",
    body: "The 90 percent coverage holds when new claims look like the calibration claims. The mix in the last half of the test year drifts on purpose, and the Evals sheet shows what that does.",
  },
  {
    lead: "The what-if edits the model's input, not the claim.",
    body: "It shows how the score responds to a changed value. It does not say what the claim would have scored had the facts been different.",
  },
  {
    lead: "The truth reveal is a reading aid.",
    body: "The label travels in the page data so it can appear instantly. It is not a secret, and in a real system it would not exist.",
  },
  {
    lead: "The language-model planner is optional, and it does not decide.",
    body: "The playbook planner is deterministic and always available. The language-model planner chooses the steps and may add one labelled note; the policy owns the decision and fixed code builds the report. It falls back to the playbook on any error, and every run is traced.",
  },
  {
    lead: "Injection detection is a tripwire.",
    body: "Instruction-like wording is matched by patterns, so paraphrase, other languages and obfuscated spelling can pass. The defence is structural: nothing in claim text is followed, and the policy reads structured evidence. Claim text reaches a decision through one route, the similar-claims lookup, which compares the narrative with labelled train narratives. The Evals sheet measures how far injected wording moves the outcome with the pattern guard on and off, on wording the patterns match and on held-out wording they do not.",
  },
  {
    lead: "Numeric grounding is not understanding.",
    body: "The checker confirms that figures, dates and ids in a report are in the evidence it cites, and that each statement is one the evidence supports. It cannot tell whether a sentence means what the evidence means, so a person still reads the cited result.",
  },
];

/** The rules the investigator runs under, as a numbered list a reviewer can check against a trace. */
export function Guardrails() {
  return (
    <ol className="max-w-[72ch] border-t border-ink">
      {GUARDRAILS.map((rule, index) => (
        <li key={rule} className="grid grid-cols-[2.25rem_minmax(0,1fr)] border-b border-rule py-2.5 text-sm text-ink-2">
          <span className="num text-ink-3">{String(index + 1).padStart(2, "0")}</span>
          <span>{rule}</span>
        </li>
      ))}
    </ol>
  );
}

/** What the project cannot claim, written plainly and kept next to the data sources. */
export function HonestLimits() {
  return (
    <dl className="grid gap-x-12 gap-y-5 md:grid-cols-2">
      {LIMITS.map((limit) => (
        <div key={limit.lead} className="border-t border-rule pt-3">
          <dt className="font-medium text-ink">{limit.lead}</dt>
          <dd className="mt-1 max-w-[56ch] text-sm text-ink-2">{limit.body}</dd>
        </div>
      ))}
    </dl>
  );
}
