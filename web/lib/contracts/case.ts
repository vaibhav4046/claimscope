import { z } from "zod";
import { Band, ClaimType, ConformalLabel, IsoDate, ScenarioCode, Split, TrapCategory, Typology, Unit } from "./common";
import { ScreenResult } from "./aml";
import { Contribution } from "./model";

/** All people, addresses, vehicles and identifiers are synthetic. */
export const Party = z.object({
  id: z.string(),
  name: z.string(),
  dobYear: z.number().int().nullable(),
  addressId: z.string(),
  addressLine: z.string(),
  postcodeDistrict: z.string(),
  phoneId: z.string().nullable(),
  emailId: z.string().nullable(),
  bankId: z.string().nullable(),
});
export type Party = z.infer<typeof Party>;

export const Vehicle = z.object({
  id: z.string(),
  reg: z.string(),
  make: z.string(),
  model: z.string(),
  modelYear: z.number().int(),
  declaredOccupants: z.number().int().min(1),
  injuredCount: z.number().int().min(0),
});
export type Vehicle = z.infer<typeof Vehicle>;

export const Supplier = z.object({ id: z.string(), name: z.string() });

/** Unstructured "dark data" attached to a claim. */
export const CaseDocument = z.object({
  id: z.string(),
  kind: z.enum(["repair_estimate", "medical_report", "police_reference", "correspondence"]),
  title: z.string(),
  text: z.string(),
});
export type CaseDocument = z.infer<typeof CaseDocument>;

export const Location = z.object({
  lat: z.number(),
  lon: z.number(),
  policeForce: z.string(),
  roadType: z.string(),
  speedLimit: z.number().int().nullable(),
  junctionDetail: z.string(),
  lightConditions: z.string(),
  weather: z.string(),
  postcodeDistrict: z.string(),
});

/** Result of looking the claim up in real STATS19 police-recorded collisions. */
export const CollisionMatch = z.object({
  found: z.boolean(),
  distanceM: z.number().nullable(),
  daysDiff: z.number().int().nullable(),
  collisionIndex: z.string().nullable(),
  severity: z.enum(["fatal", "serious", "slight"]).nullable(),
  vehiclesInRecord: z.number().int().nullable(),
  casualtiesInRecord: z.number().int().nullable(),
});
export type CollisionMatch = z.infer<typeof CollisionMatch>;

export const Scenario = z.object({
  code: ScenarioCode,
  label: z.string(),
  fired: z.boolean(),
  /** 0 to 1 strength of the signal when fired, 0 when not. */
  severity: Unit,
  /** One sentence with the concrete numbers behind the decision. */
  evidence: z.string(),
});
export type Scenario = z.infer<typeof Scenario>;

export const Risk = z.object({
  raw: z.number(),
  probability: Unit,
  band: Band,
  conformal: ConformalLabel,
  /** Percentile of an unsupervised anomaly score within the test split, 0 to 1. */
  anomaly: Unit,
  /** 1 is the riskiest claim in the test split. */
  rank: z.number().int().min(1),
  /** probability times amountClaimed, in GBP. */
  expectedLoss: z.number().min(0),
  /** Top contributions by absolute value. */
  contributions: z.array(Contribution).max(12),
});
export type Risk = z.infer<typeof Risk>;

/** Ground truth exists only because the claims are simulated. The UI hides it behind a reveal. */
export const Truth = z.object({
  isFraud: z.boolean(),
  typology: Typology.nullable(),
  trap: TrapCategory.nullable(),
});
export type Truth = z.infer<typeof Truth>;

export const CaseFile = z.object({
  /** CLM-000123 */
  id: z.string().regex(/^CLM-\d{6}$/),
  split: Split,
  /** Inverse sampling probability, so weighted metrics represent the full test population. */
  sampleWeight: z.number().min(1),
  claimType: ClaimType,
  lossDate: IsoDate,
  reportedDate: IsoDate,
  policyInceptionDate: IsoDate,
  amountClaimed: z.number().min(0),
  /** Noisy independent estimate of a typical amount for this claim, as a repair estimator would give. */
  amountBenchmark: z.number().min(0),
  location: Location,
  policeAttendedClaimed: z.boolean(),
  collisionMatch: CollisionMatch,
  claimant: Party,
  vehicle: Vehicle,
  repairer: Supplier.nullable(),
  solicitor: Supplier.nullable(),
  payeeName: z.string(),
  narrative: z.string(),
  documents: z.array(CaseDocument),
  /** Exact vector the model scores. Keys equal ModelBundle.features[].name. */
  features: z.record(z.string(), z.number()),
  risk: Risk,
  scenarios: z.array(Scenario),
  ringId: z.string().nullable(),
  screening: ScreenResult,
  truth: Truth,
});
export type CaseFile = z.infer<typeof CaseFile>;
