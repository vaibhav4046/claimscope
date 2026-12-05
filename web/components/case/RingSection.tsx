import { RingMiniGraph } from "@/components/network/RingMiniGraph";
import { Stat, StatList } from "@/components/ui/Stat";
import type { Ring } from "@/lib/contracts";
import { formatGbp, formatInt, formatPercent } from "@/lib/format";

/**
 * The ring this claim belongs to, drawn small. Rings are found by shared phone, email, bank,
 * vehicle, address or repairer, and a ring of weak links alone is usually a household, so the
 * text says which kind of ring this is.
 */
export function RingSection({ ring, claimId }: { ring: Ring; claimId: string }) {
  return (
    <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <RingMiniGraph ring={ring} highlightClaimId={claimId} height={340} />
      <div>
        <StatList className="grid-cols-2">
          <Stat label="Claims in ring" value={formatInt(ring.size)} />
          <Stat label="Total claimed" value={formatGbp(ring.totalClaimed)} />
          <Stat label="Ring risk" value={formatPercent(ring.score, 0)} note="Aggregate of the members' scores." />
        </StatList>
        {ring.weakLinksOnly ? (
          <p className="mt-5 max-w-[48ch] text-sm text-ink-2">
            Every link here is weak: a shared address or repairer. Households and busy garages produce rings like this
            honestly, so the harness does not treat it as a network signal on its own.
          </p>
        ) : (
          <p className="mt-5 max-w-[48ch] text-sm text-ink-2">
            At least one link is strong: a shared phone, email, bank account or vehicle ties these claims to the same
            real-world contact. That is a reason to look, not proof of coordination.
          </p>
        )}
      </div>
    </div>
  );
}
