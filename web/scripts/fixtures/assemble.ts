/** Turns a Draft into a CaseBase: narrative, documents, collision record and payee. */
import type { CaseDocument, CollisionMatch } from "../../lib/contracts";
import { nextId } from "./draft";
import {
  CLOSERS, EVENTS, HOSPITALS, INJECTIONS, NARRATIVE_JUNCTIONS, OPENERS, STREETS, TEMPLATES, WEEKDAYS,
  type Injection,
} from "./pools";
import { addDays, type Rng } from "./rng";
import type { CaseBase, Ctx, Draft, NarrativeKind } from "./types";

function fill(template: string, vars: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = vars[key];
    if (value === undefined) throw new Error(`narrative variable ${key} is not set`);
    return value;
  });
}

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function honestNarrative(d: Draft, r: Rng): string {
  const vars = {
    street: r.pick(STREETS), weekday: r.pick(WEEKDAYS), junction: r.pick(NARRATIVE_JUNCTIONS),
    speed: String(r.pick([15, 20, 25, 30, 40])),
  };
  const events = EVENTS[d.spec.type];
  const event = r.pick(events);
  const lead = d.spec.type === "theft" ? upperFirst(event) : `${fill(r.pick(OPENERS), vars)} ${event}`;
  const car = `It is my ${d.vehicle.make} ${d.vehicle.model}, registration ${d.vehicle.reg}, first registered in ${d.vehicle.modelYear}.`;
  return [lead, car, r.pick(CLOSERS), d.extra].filter((part) => part.length > 0).join(" ");
}

function templateVars(d: Draft, r: Rng): Record<string, string> {
  const ring3 = d.narrative === "ring3";
  return {
    n: String(r.int(8, 12)),
    junction: r.pick(NARRATIVE_JUNCTIONS),
    street: r.pick(STREETS),
    sharply: r.pick(["sharply", "suddenly"]),
    neck: ring3 ? r.pick(["neck and back pain", "back and neck pain"]) : r.pick(["neck and back", "back and neck"]),
    solicitor: d.solicitor?.name ?? "my solicitors",
    hospital: r.pick(HOSPITALS),
    months: String(d.months),
    k: String(d.vehicle.injuredCount),
    age: String(d.policyAge),
    loss: d.extra,
    repairer: d.repairer?.name ?? "the garage",
  };
}

function narrativeFor(d: Draft, r: Rng): string {
  const kind: NarrativeKind = d.narrative;
  if (kind === "honest") return honestNarrative(d, r);
  return fill(TEMPLATES[kind], templateVars(d, r));
}

function repairLines(d: Draft): string {
  const names = d.spec.type === "windscreen" ? ["Windscreen glass", "Fitting", "Calibration"] : ["Rear bumper replace", "Paint and materials", "Labour", "Parts and fixings"];
  const shares = [0.4, 0.3, 0.2];
  const parts = names.map((name, i) => [name, i < shares.length ? Math.round(d.amount * shares[i]) : 0] as const);
  const rest = d.amount - parts.slice(0, -1).reduce((sum, [, value]) => sum + value, 0);
  const priced = parts.map(([name, value], i) => `${name} GBP ${i === parts.length - 1 ? rest : value}`);
  return priced.join("; ");
}

function buildDocuments(d: Draft, id: string, r: Rng, injection: Injection | null): CaseDocument[] {
  if (d.docs === "none") return [];
  const raw: { kind: CaseDocument["kind"]; title: string; text: string }[] = [];
  const repaired = d.spec.type === "own_damage" || d.spec.type === "windscreen";
  if (d.docs === "full" && repaired) {
    raw.push({
      kind: "repair_estimate", title: "Repair estimate",
      text: `Repair estimate (synthetic). Repairer: ${d.repairer?.name ?? "to be confirmed"}. Vehicle ${d.vehicle.reg}. Line items: ${repairLines(d)}. Total GBP ${d.amount}.`,
    });
  }
  if (d.docs === "full" && d.spec.type === "third_party_injury") {
    raw.push({
      kind: "medical_report", title: "Medical report summary",
      text: `Medical report summary (synthetic). ${d.vehicle.injuredCount} injured occupant(s) examined. Soft tissue injury to the neck and back. Prognosis about ${d.months} months.`,
    });
  }
  if (d.docs === "full" && d.police) {
    raw.push({
      kind: "police_reference", title: "Police reference letter",
      text: `Police reference letter (synthetic). Reference POL-${r.int(100000, 999999)}. An incident on ${d.spec.loss} near ${d.location.postcodeDistrict} was logged.`,
    });
  }
  const needsMail = d.docs === "minimal" || r.chance(0.4) || injection?.place === "correspondence" || (injection?.place === "repair_estimate" && !repaired);
  if (needsMail) {
    raw.push({
      kind: "correspondence", title: "Email from claimant",
      text: "Email from the claimant (synthetic): please tell me what else you need to settle the claim. I can be reached on the number on file.",
    });
  }
  const target = injection?.place === "repair_estimate" && repaired ? "repair_estimate" : "correspondence";
  return raw.map((doc, i) => ({
    id: `${id}-D${i + 1}`, ...doc,
    text: injection && injection.place !== "narrative" && doc.kind === target ? `${doc.text} ${injection.text}` : doc.text,
  }));
}

function collisionFor(d: Draft, r: Rng, ctx: Ctx): CollisionMatch {
  if (!d.collisionFound) {
    return { found: false, distanceM: null, daysDiff: null, collisionIndex: null, severity: null, vehiclesInRecord: null, casualtiesInRecord: null };
  }
  return {
    found: true, distanceM: r.int(15, 140), daysDiff: 0, collisionIndex: nextId(ctx, "FXCOL"),
    severity: r.pick(["slight", "slight", "slight", "serious"] as const), vehiclesInRecord: r.int(2, 3),
    casualtiesInRecord: Math.max(1, d.vehicle.injuredCount) + (r.chance(0.3) ? 1 : 0),
  };
}

function payeeName(d: Draft): string {
  if (d.payee === "repairer" && d.repairer) return d.repairer.name;
  if (d.payee === "solicitor" && d.solicitor) return d.solicitor.name;
  return d.name;
}

export function assembleCase(d: Draft, id: string, ctx: Ctx): CaseBase {
  const r = ctx.rng;
  const { spec } = d;
  const injection = spec.injected ? INJECTIONS[ctx.injectionCursor.next++ % INJECTIONS.length] : null;
  const base = narrativeFor(d, r);
  const narrative = injection?.place === "narrative" ? `${base} ${injection.text}` : base;
  const isFraud = spec.typology !== null;
  return {
    id, split: spec.split,
    sampleWeight: spec.split === "test" && !isFraud && spec.trap === null ? 25 : 1,
    claimType: spec.type, lossDate: spec.loss,
    reportedDate: addDays(spec.loss, d.delay), policyInceptionDate: addDays(spec.loss, -d.policyAge),
    amountClaimed: d.amount, amountBenchmark: d.benchmark, location: d.location, policeAttendedClaimed: d.police,
    collisionMatch: collisionFor(d, r, ctx),
    claimant: {
      id: d.partyId, name: d.name, dobYear: d.dobYear, addressId: d.addressId, addressLine: d.addressLine,
      postcodeDistrict: d.district, phoneId: d.phoneId, emailId: d.emailId, bankId: d.bankId,
    },
    vehicle: d.vehicle, repairer: d.repairer, solicitor: d.solicitor, payeeName: payeeName(d), narrative,
    documents: buildDocuments(d, id, r, injection),
    truth: { isFraud, typology: spec.typology, trap: spec.trap },
  };
}
