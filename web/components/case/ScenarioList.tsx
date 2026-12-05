import type { Scenario } from "@/lib/contracts";
import { formatPercent, plural } from "@/lib/format";

function Strength({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="block h-1.5 w-16 bg-paper-2">
        <span className="block h-full bg-signal" style={{ width: `${Math.max(4, value * 100)}%` }} />
      </span>
      <span className="num text-xs text-ink-2">{formatPercent(value, 0)}</span>
    </span>
  );
}

function FiredRow({ scenario }: { scenario: Scenario }) {
  return (
    <li className="grid gap-x-8 gap-y-1.5 border-b border-rule py-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <div>
        <p className="flex items-center gap-2 font-medium text-ink">
          <span aria-hidden="true" className="block size-2 shrink-0 bg-signal" />
          {scenario.label}
        </p>
        <div className="mt-1.5 pl-4">
          <span className="sr-only">Strength </span>
          <Strength value={scenario.severity} />
        </div>
      </div>
      <p className="max-w-[66ch] text-sm text-ink-2">{scenario.evidence}</p>
    </li>
  );
}

function QuietRow({ scenario }: { scenario: Scenario }) {
  return (
    <li className="grid gap-x-8 gap-y-0.5 border-b border-rule py-2.5 text-sm md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <p className="flex items-center gap-2 text-ink-2">
        <span aria-hidden="true" className="block size-2 shrink-0 border border-ink-3" />
        {scenario.label}
      </p>
      <p className="max-w-[66ch] text-ink-3">{scenario.evidence}</p>
    </li>
  );
}

/**
 * Rules the claim was checked against. Each one states its own threshold and the numbers behind
 * the decision, so a fired scenario can be checked by hand. The quiet ones stay available, folded.
 */
export function ScenarioList({ scenarios }: { scenarios: readonly Scenario[] }) {
  const fired = scenarios.filter((s) => s.fired).sort((a, b) => b.severity - a.severity);
  const quiet = scenarios.filter((s) => !s.fired);
  return (
    <div>
      {fired.length === 0 ? (
        <p className="border border-dashed border-rule-strong px-4 py-3 text-sm text-ink-2">
          None of the {scenarios.length} scenarios fired on this claim. That is evidence the claim looks ordinary, not proof that it is.
        </p>
      ) : (
        <ul aria-label="Scenarios that fired" className="border-t border-rule">
          {fired.map((scenario) => (
            <FiredRow key={scenario.code} scenario={scenario} />
          ))}
        </ul>
      )}
      {quiet.length > 0 ? (
        <details className="mt-4">
          <summary className="inline-block py-1 text-sm font-medium text-data underline underline-offset-2">
            {plural(quiet.length, "scenario")} did not fire
          </summary>
          <ul aria-label="Scenarios that did not fire" className="mt-2 border-t border-rule">
            {quiet.map((scenario) => (
              <QuietRow key={scenario.code} scenario={scenario} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
