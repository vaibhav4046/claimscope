import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { FILTER_VALUE_LABELS } from "@/lib/triage/labels";
import { activeFilters, triageHref, type TriageState } from "@/lib/triage/query";

/** One chip per active filter; the chip is the link that removes it. */
export function ActiveFilters({ state }: { state: TriageState }) {
  const chips = activeFilters(state, FILTER_VALUE_LABELS);
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Active filters" className="mt-4 flex flex-wrap gap-2">
      {chips.map((chip) => (
        <li key={chip.key}>
          <Link
            href={triageHref(chip.without)}
            aria-label={`Remove filter ${chip.label}`}
            className="tag gap-1.5 py-1 text-ink no-underline hover:border-ink"
          >
            {chip.label}
            <Icon name="close" size={12} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
