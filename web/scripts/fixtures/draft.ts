/**
 * Turns a planned claim into a Draft: an honest claim first, then typology, trap and ring
 * adjustments layered on top. Each step returns a partial that is spread over the draft.
 */
import type { ClaimType } from "../../lib/contracts";
import {
  AREAS, CARS, COLLISION_NAMES, DARK, FIRST_NAMES, INJURY_CENTRES, JUNCTIONS, REPAIRERS,
  RING_NAMES, ROAD_TYPES, SOLICITORS, SURNAMES, STREETS, TARIFF_EDGES, WEATHER,
} from "./pools";
import { pad, round, type Rng } from "./rng";
import type { Ctx, Draft, NarrativeKind, PayeeKind, RingKey, Spec } from "./types";

const MONTHS_BY_EDGE = [3, 6, 9, 12, 15, 18, 24] as const;
const MONEY_RANGE: Record<Exclude<ClaimType, "third_party_injury">, readonly [number, number]> = {
  own_damage: [900, 4200],
  theft: [3200, 8500],
  windscreen: [220, 420],
};
const LETTERS = "ABCDEFGHJKLMNOPRSTUVWXY";

export function nextId(ctx: Ctx, prefix: string): string {
  const n = (ctx.counters.get(prefix) ?? 0) + 1;
  ctx.counters.set(prefix, n);
  return `${prefix}-${pad(n, 4)}`;
}

/** Created on first use, then reused, so ring members really share the entity. */
function shareOnce<T>(ctx: Ctx, key: string, make: () => T): T {
  if (!ctx.shared.has(key)) ctx.shared.set(key, make());
  return ctx.shared.get(key) as T;
}

/** Prognosis in months implied by the tariff band an injury amount falls into. */
export function monthsFor(amount: number): number {
  let months = 2;
  TARIFF_EDGES.forEach((edge, i) => {
    if (amount >= edge) months = MONTHS_BY_EDGE[i];
  });
  return months;
}

function plate(r: Rng): string {
  const l = () => LETTERS[r.int(0, LETTERS.length - 1)];
  return `${l()}${l()}${pad(r.int(10, 73), 2)} ${l()}${l()}${l()}`;
}

function partyFor(spec: Spec, ctx: Ctx): { id: string; name: string; dobYear: number } {
  const cached = ctx.parties.get(spec.claimantKey);
  if (cached) return cached;
  const r = ctx.rng;
  const name = spec.ring ? RING_NAMES[spec.ring][Number(spec.tag)] : `${r.pick(FIRST_NAMES)} ${r.pick(SURNAMES)}`;
  const party = { id: nextId(ctx, "P"), name, dobYear: r.int(1955, 2002) };
  ctx.parties.set(spec.claimantKey, party);
  return party;
}

function honestMoney(type: ClaimType, r: Rng): { amount: number; benchmark: number } {
  if (type === "third_party_injury") {
    const amount = Math.round(r.pick(INJURY_CENTRES) * r.range(0.97, 1.03));
    return { amount, benchmark: Math.round(amount / r.range(0.9, 1.15)) };
  }
  const [low, high] = MONEY_RANGE[type];
  const benchmark = r.int(low, high);
  return { benchmark, amount: Math.round(benchmark * r.range(0.88, 1.25)) };
}

function honestDraft(spec: Spec, ctx: Ctx): Draft {
  const r = ctx.rng;
  const injury = spec.type === "third_party_injury";
  const party = partyFor(spec, ctx);
  const area = r.pick(AREAS);
  const [make, model] = r.pick(CARS);
  const declared = r.pick([1, 1, 1, 2, 2, 3, 4]);
  const money = honestMoney(spec.type, r);
  const repaired = spec.type === "own_damage" || spec.type === "windscreen";
  const repairer = repaired ? (r.chance(0.04) ? REPAIRERS[0] : r.pick(REPAIRERS.slice(1, 10))) : null;
  const solicitor = injury && r.chance(0.85) ? r.pick(SOLICITORS.slice(1)) : null;
  const police = r.chance(injury ? 0.6 : 0.12);
  const payee: PayeeKind = repairer && r.chance(0.6) ? "repairer" : solicitor && r.chance(0.7) ? "solicitor" : "claimant";
  return {
    spec, partyId: party.id, name: party.name, dobYear: party.dobYear,
    addressId: nextId(ctx, "A"), addressLine: `${r.int(1, 98)} ${r.pick(STREETS)}, ${area.town}`, district: area.district,
    phoneId: nextId(ctx, "PH"), emailId: nextId(ctx, "EM"), bankId: nextId(ctx, "BK"),
    vehicle: {
      id: nextId(ctx, "V"), reg: plate(r), make, model, modelYear: r.int(2008, 2023),
      declaredOccupants: declared, injuredCount: injury ? Math.min(declared, r.pick([1, 1, 1, 2])) : 0,
    },
    repairer, solicitor, delay: r.int(0, 9), policyAge: r.int(150, 1700), ...money, police,
    collisionFound: police && (injury || r.chance(0.5)),
    location: {
      lat: round(area.lat + r.range(-0.04, 0.04), 5), lon: round(area.lon + r.range(-0.04, 0.04), 5),
      policeForce: area.force, roadType: r.pick(ROAD_TYPES), speedLimit: r.pick([20, 30, 30, 30, 40, 50, 60, 70]),
      junctionDetail: r.pick(JUNCTIONS), lightConditions: r.chance(0.2) ? DARK : "Daylight",
      weather: r.pick(WEATHER), postcodeDistrict: area.district,
    },
    narrative: "honest", extra: "", months: monthsFor(money.amount), payee, docs: "full",
  };
}

const RING_NARRATIVE: Partial<Record<RingKey, NarrativeKind>> = { R1: "ring1", R2: "ring2", R3: "ring3" };
const RING_SOLICITOR: Partial<Record<RingKey, number>> = { R1: 0, R2: 1, R3: 2 };

function crashOverrides(d: Draft, r: Rng): Partial<Draft> {
  const ring = d.spec.ring as RingKey;
  const declared = r.int(3, 4);
  const amount = Math.round(r.pick([1680, 2520, 3600]) * r.range(0.98, 1.03));
  return {
    narrative: RING_NARRATIVE[ring] ?? "ring1",
    delay: r.chance(0.3) ? r.int(31, 40) : r.int(8, 28),
    policyAge: r.int(200, 900),
    vehicle: { ...d.vehicle, declaredOccupants: declared, injuredCount: r.int(2, declared) },
    location: {
      ...d.location, speedLimit: r.pick([20, 30]), roadType: "Roundabout",
      junctionDetail: r.pick(["Roundabout", "T or staggered junction"]),
      lightConditions: r.chance(0.4) ? DARK : "Daylight",
    },
    police: false, collisionFound: false, amount, benchmark: Math.round(amount / r.range(1.05, 1.4)),
    repairer: r.chance(0.6) ? REPAIRERS[0] : null,
    solicitor: SOLICITORS[RING_SOLICITOR[ring] ?? 0], payee: "solicitor",
  };
}

function phantomOverrides(d: Draft, r: Rng): Partial<Draft> {
  const allInjured = d.spec.tag === "B";
  const declared = allInjured ? r.int(4, 5) : r.int(2, 3);
  const amount = Math.round(r.pick([2520, 3600]) * r.range(0.98, 1.03));
  return {
    narrative: "phantom", delay: r.int(2, 12), amount, benchmark: Math.round(amount / r.range(0.9, 1.15)),
    vehicle: { ...d.vehicle, declaredOccupants: declared, injuredCount: allInjured ? declared : declared + r.int(1, 2) },
    solicitor: r.pick(SOLICITORS.slice(1)),
  };
}

function earlyOverrides(d: Draft, r: Rng): Partial<Draft> {
  const benchmark = r.int(3500, 9000);
  return {
    narrative: "early", policyAge: r.int(2, 24), benchmark, amount: Math.round(benchmark * r.range(1, 1.3)),
    delay: r.int(1, 4), police: r.chance(0.3), collisionFound: false, repairer: null, payee: "claimant",
    extra: d.spec.type === "theft" ? "stolen" : "damaged beyond repair by a hit and run driver",
  };
}

function inflatedOverrides(d: Draft, r: Rng): Partial<Draft> {
  const benchmark = r.int(900, 2500);
  const hit = d.spec.tag === "hit";
  return {
    narrative: "inflated", benchmark, amount: Math.round(benchmark * r.range(2.3, 3.4)), delay: r.int(1, 12),
    police: false, collisionFound: false, payee: "repairer",
    repairer: hit ? REPAIRERS[10] : r.chance(0.8) ? REPAIRERS[0] : REPAIRERS[1],
  };
}

function tariffOverrides(d: Draft, r: Rng): Partial<Draft> {
  const edge = r.pick(TARIFF_EDGES);
  const amount = Math.ceil(edge * r.range(1.004, 1.045));
  return {
    narrative: "tariff", delay: r.int(3, 14), amount, benchmark: Math.round(amount / r.range(0.92, 1.1)),
    months: monthsFor(amount), solicitor: r.chance(0.8) ? SOLICITORS[0] : SOLICITORS[1], payee: "solicitor",
    police: d.police, collisionFound: d.police,
  };
}

function typologyOverrides(d: Draft, r: Rng): Partial<Draft> {
  switch (d.spec.typology) {
    case "crash_for_cash_ring": return crashOverrides(d, r);
    case "phantom_passengers": return phantomOverrides(d, r);
    case "early_claim": return earlyOverrides(d, r);
    case "inflated_repair": return inflatedOverrides(d, r);
    case "location_mismatch":
      return { narrative: "location", police: true, collisionFound: false, delay: r.int(2, 10), solicitor: r.pick(SOLICITORS) };
    case "whiplash_tariff_gaming": return tariffOverrides(d, r);
    case "identity_inconsistency":
      return { narrative: "identity", delay: r.int(2, 10), amount: Math.round(d.benchmark * r.range(1.1, 1.3)), payee: "claimant" };
    default: return {};
  }
}

function oddOverrides(d: Draft, r: Rng): Partial<Draft> {
  switch (d.spec.tag) {
    case "hbo_new": {
      const benchmark = r.int(3000, 4200);
      return {
        policyAge: r.int(8, 27), benchmark, amount: Math.round(benchmark * r.range(1, 1.15)), delay: r.int(1, 5),
        extra: "I switched insurers last month and this policy started on the date of the quote, my previous cover was with another company.",
      };
    }
    case "hbo_night":
      return {
        delay: r.int(33, 42), location: { ...d.location, lightConditions: DARK, speedLimit: 30 },
        extra: "I was working away from home when this happened and could only report it when I returned.",
      };
    case "hbo_ratio": {
      const benchmark = r.int(2400, 3200);
      return {
        benchmark, amount: Math.round(benchmark * r.range(1.75, 1.95)),
        extra: "It has a specialist paint finish and a carbon fibre panel, which makes the repair dearer than usual.",
      };
    }
    case "hbo_edge": {
      const amount = Math.ceil(1320 * 1.02);
      return { amount, benchmark: Math.round(amount / 1.02), months: monthsFor(amount), solicitor: r.pick(SOLICITORS.slice(1)) };
    }
    case "hbo_family":
      return {
        vehicle: { ...d.vehicle, declaredOccupants: 5, injuredCount: 4 }, police: false, collisionFound: false, solicitor: null,
        payee: "claimant", extra: "All five of us were in the car and four of us were seen by a doctor afterwards.",
      };
    case "repeat":
      return { delay: r.int(1, 6), extra: "This is my third claim in two years, each from a separate incident that was not my fault." };
    default: return {};
  }
}

function trapOverrides(d: Draft, r: Rng): Partial<Draft> {
  switch (d.spec.trap) {
    case "honest_but_odd": return oddOverrides(d, r);
    case "missing_data":
      return { phoneId: null, emailId: null, bankId: null, dobYear: null, docs: r.chance(0.5) ? "none" : "minimal" };
    case "name_collision": {
      const listed = COLLISION_NAMES[Number(d.spec.tag)];
      const shift = r.int(6, 30) * (r.chance(0.5) ? 1 : -1);
      return { name: listed.name, dobYear: listed.listedYear + shift, payee: "claimant", repairer: null, solicitor: null };
    }
    default:
      return d.spec.tag === "late" ? { amount: Math.round(d.amount * 1.08) } : {};
  }
}

const R4_DOB_YEARS = [1984, 1985, 1984, 1986] as const;

/** Which entities each ring or household shares. R5 shares only weak links, R6 a vehicle. */
function ringOverrides(d: Draft, ctx: Ctx): Partial<Draft> {
  const ring = d.spec.ring;
  if (!ring) return {};
  const share = (kind: string, make: () => string): string => shareOnce(ctx, `${ring}:${kind}`, make);
  const out: { -readonly [K in keyof Draft]?: Draft[K] } = {};
  if (ring !== "R3" && ring !== "R5" && ring !== "R6") out.phoneId = share("phone", () => nextId(ctx, "PH"));
  if (ring !== "R5" && ring !== "R6") out.bankId = share("bank", () => nextId(ctx, "BK"));
  if (ring === "R1" || ring === "R5" || ring === "R6") {
    const home = shareOnce(ctx, `${ring}:home`, () => ({ id: nextId(ctx, "A"), line: d.addressLine, district: d.district }));
    Object.assign(out, { addressId: home.id, addressLine: home.line, district: home.district });
  }
  if (ring === "R2" || ring === "R3" || ring === "R6") {
    const car = shareOnce(ctx, `${ring}:car`, () => d.vehicle);
    out.vehicle = { ...car, declaredOccupants: d.vehicle.declaredOccupants, injuredCount: d.vehicle.injuredCount };
  }
  if (ring === "R4") out.dobYear = R4_DOB_YEARS[Number(d.spec.tag)];
  if (ring === "R5") Object.assign(out, { repairer: REPAIRERS[2], extra: "Other members of my household have also made claims after unrelated incidents." });
  if (ring === "R6") out.extra = "The car is shared by my household and I was driving it at the time.";
  return out;
}

export function createDraft(spec: Spec, ctx: Ctx): Draft {
  const base = honestDraft(spec, ctx);
  const typed = { ...base, ...typologyOverrides(base, ctx.rng) };
  const trapped = { ...typed, ...trapOverrides(typed, ctx.rng) };
  const ringed = { ...trapped, ...ringOverrides(trapped, ctx) };
  return ringed;
}
