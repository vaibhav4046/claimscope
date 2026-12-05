import type { ReactNode } from "react";
import type { CaseFile } from "@/lib/contracts";
import { amountVersusBenchmark, claimTiming } from "@/lib/case/derive";
import { CLAIM_TYPE_LABEL } from "@/lib/triage/labels";
import { formatDate, formatGbp, plural } from "@/lib/format";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="label border-b border-ink pb-1.5">{title}</h3>
      <dl>{children}</dl>
    </div>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-4 border-b border-rule py-2 text-sm">
      <dt className="text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Id({ value }: { value: string | null }) {
  return value ? <span className="num">{value}</span> : <span className="text-ink-3">Not given</span>;
}

function benchmarkText(c: CaseFile): string {
  const ratio = amountVersusBenchmark(c);
  if (ratio === null) return "No benchmark for this claim";
  return `${ratio.toFixed(2)} times the benchmark of ${formatGbp(c.amountBenchmark)}`;
}

function ClaimGroup({ c }: { c: CaseFile }) {
  const timing = claimTiming(c);
  return (
    <Group title="Claim">
      <Row term="Claim type">{CLAIM_TYPE_LABEL[c.claimType]}</Row>
      <Row term="Loss date">{formatDate(c.lossDate)}</Row>
      <Row term="Reported">
        {formatDate(c.reportedDate)}, {plural(timing.reportingDelayDays, "day")} after the loss
      </Row>
      <Row term="Policy started">
        {formatDate(c.policyInceptionDate)}, {plural(timing.policyAgeAtLossDays, "day")} before the loss
      </Row>
      <Row term="Amount claimed">
        <span className="num">{formatGbp(c.amountClaimed)}</span>
        <span className="block text-xs text-ink-3">{benchmarkText(c)}</span>
      </Row>
      <Row term="Police">{c.policeAttendedClaimed ? "Claimant says police attended" : "No police attendance claimed"}</Row>
      <Row term="Payee">
        {c.payeeName}
        {c.payeeName === c.claimant.name ? null : <span className="block text-xs text-signal-ink">Differs from the claimant</span>}
      </Row>
    </Group>
  );
}

function PartiesGroup({ c }: { c: CaseFile }) {
  const { claimant } = c;
  return (
    <Group title="Parties">
      <Row term="Claimant">
        {claimant.name}
        <span className="block text-xs text-ink-3">{claimant.dobYear ? `Born ${claimant.dobYear}` : "Birth year not given"}</span>
      </Row>
      <Row term="Address">
        {claimant.addressLine}
        <span className="block text-xs text-ink-3">
          <span className="num">{claimant.addressId}</span>
        </span>
      </Row>
      <Row term="Phone">
        <Id value={claimant.phoneId} />
      </Row>
      <Row term="Email">
        <Id value={claimant.emailId} />
      </Row>
      <Row term="Bank account">
        <Id value={claimant.bankId} />
      </Row>
      <Row term="Repairer">{c.repairer ? c.repairer.name : <span className="text-ink-3">None named</span>}</Row>
      <Row term="Solicitor">{c.solicitor ? c.solicitor.name : <span className="text-ink-3">None named</span>}</Row>
    </Group>
  );
}

function VehicleGroup({ c }: { c: CaseFile }) {
  const { vehicle } = c;
  return (
    <Group title="Vehicle">
      <Row term="Registration">
        <span className="num">{vehicle.reg}</span>
      </Row>
      <Row term="Make and model">
        {vehicle.make} {vehicle.model}, {vehicle.modelYear}
      </Row>
      <Row term="Occupants">{plural(vehicle.declaredOccupants, "person", "people")} declared</Row>
      <Row term="Injured">{vehicle.injuredCount} claimed</Row>
    </Group>
  );
}

function PlaceGroup({ c }: { c: CaseFile }) {
  const { location } = c;
  return (
    <Group title="Place of loss">
      <Row term="Police force">{location.policeForce}</Row>
      <Row term="Road">
        {location.roadType}
        {location.speedLimit ? `, ${location.speedLimit} mph limit` : ", limit not recorded"}
      </Row>
      <Row term="Junction">{location.junctionDetail}</Row>
      <Row term="Conditions">
        {location.lightConditions}, {location.weather.toLowerCase()}
      </Row>
      <Row term="Postcode district">
        <span className="num">{location.postcodeDistrict}</span>
      </Row>
    </Group>
  );
}

/** Four ruled groups of plain facts. Every name, address and plate here is synthetic. */
export function ClaimFacts({ c }: { c: CaseFile }) {
  return (
    <div className="grid gap-x-16 gap-y-10 md:grid-cols-2">
      <ClaimGroup c={c} />
      <PartiesGroup c={c} />
      <VehicleGroup c={c} />
      <PlaceGroup c={c} />
    </div>
  );
}
