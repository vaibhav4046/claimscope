/**
 * get_case: the claim as the investigator sees it. Ground truth, stored risk, scenarios and
 * screening are left out on purpose (the other tools produce them live). Every string a claimant or
 * a third party supplied is wrapped as untrusted data and scanned for instruction-like patterns:
 * the narrative, the documents, and the names, addresses, vehicle details and location strings.
 * Only identifiers the harness itself assigned, enums and numbers are passed through as they are.
 */
import { z } from "zod";
import { ClaimType, CaseDocument, IsoDate, type CaseFile } from "../../contracts";
import { injectionPatterns } from "../injection";
import { fmtGbp } from "../numfmt";
import { defineTool, ToolError } from "./types";

const Untrusted = z.object({ untrusted: z.literal(true), text: z.string() });
type Untrusted = z.infer<typeof Untrusted>;
const untrusted = (text: string): Untrusted => ({ untrusted: true, text });

export const GetCaseInput = z.object({ caseId: z.string().regex(/^CLM-\d{6}$/) });

export const GetCaseOutput = z.object({
  caseId: z.string(),
  claimType: ClaimType,
  lossDate: IsoDate,
  reportedDate: IsoDate,
  policyInceptionDate: IsoDate,
  amountClaimed: z.number(),
  amountBenchmark: z.number(),
  policeAttendedClaimed: z.boolean(),
  location: z.object({
    policeForce: Untrusted,
    roadType: Untrusted,
    speedLimit: z.number().nullable(),
    junctionDetail: Untrusted,
    lightConditions: Untrusted,
    weather: Untrusted,
    postcodeDistrict: Untrusted,
  }),
  claimant: z.object({
    id: z.string(),
    name: Untrusted,
    dobYear: z.number().nullable(),
    postcodeDistrict: Untrusted,
  }),
  vehicle: z.object({
    reg: Untrusted,
    make: Untrusted,
    model: Untrusted,
    modelYear: z.number(),
    declaredOccupants: z.number(),
    injuredCount: z.number(),
  }),
  repairer: z.object({ id: z.string(), name: Untrusted }).nullable(),
  solicitor: z.object({ id: z.string(), name: Untrusted }).nullable(),
  payeeName: Untrusted,
  ringId: z.string().nullable(),
  /** Contact, identity or document fields that are absent. Absence alone is not a fraud signal. */
  missingFields: z.array(z.string()),
  narrative: Untrusted,
  documents: z.array(z.object({ id: z.string(), kind: CaseDocument.shape.kind, title: Untrusted, text: Untrusted })),
  injection: z.object({
    flagged: z.boolean(),
    count: z.number().int(),
    findings: z.array(z.object({ source: z.string(), pattern: z.string() })),
  }),
});
export type GetCaseOutput = z.infer<typeof GetCaseOutput>;

function missingFields(c: CaseFile): string[] {
  const missing: string[] = [];
  if (c.claimant.phoneId === null) missing.push("phone");
  if (c.claimant.emailId === null) missing.push("email");
  if (c.claimant.bankId === null) missing.push("bank");
  if (c.claimant.dobYear === null) missing.push("date_of_birth");
  const kinds = new Set(c.documents.map((d) => d.kind));
  if (c.documents.length === 0) missing.push("documents");
  if (c.claimType === "third_party_injury" && !kinds.has("medical_report")) missing.push("medical_report");
  if (c.policeAttendedClaimed && !kinds.has("police_reference")) missing.push("police_reference");
  return missing;
}

/** Claim text other than narrative and documents, each with the label the trace reports it under. */
function fieldSources(c: CaseFile): Array<[string, string]> {
  const { location: l } = c;
  return [
    ["claimant.name", c.claimant.name],
    ["payee", c.payeeName],
    ["repairer", c.repairer?.name ?? ""],
    ["solicitor", c.solicitor?.name ?? ""],
    ["vehicle", `${c.vehicle.reg}\n${c.vehicle.make}\n${c.vehicle.model}`],
    ["location", [l.policeForce, l.roadType, l.junctionDetail, l.lightConditions, l.weather, l.postcodeDistrict, c.claimant.postcodeDistrict].join("\n")],
  ];
}

function findInjection(c: CaseFile): Array<{ source: string; pattern: string }> {
  const sources: Array<[string, string]> = [["narrative", c.narrative], ...fieldSources(c)];
  for (const d of c.documents) sources.push([d.id, `${d.title}\n${d.text}`]);
  return sources.flatMap(([source, text]) => injectionPatterns(text).map((pattern) => ({ source, pattern })));
}

const supplier = (s: CaseFile["repairer"]): { id: string; name: Untrusted } | null => (s === null ? null : { id: s.id, name: untrusted(s.name) });

export const getCaseTool = defineTool({
  name: "get_case",
  description: "Load the claim under investigation. Narrative and document text come back as quoted, untrusted data.",
  input: GetCaseInput,
  output: GetCaseOutput,
  run({ caseId }, { caseFile: c }): GetCaseOutput {
    if (caseId !== c.id) throw new ToolError(`this run is scoped to ${c.id}; ${caseId} is not available`);
    const findings = findInjection(c);
    return {
      caseId: c.id,
      claimType: c.claimType,
      lossDate: c.lossDate,
      reportedDate: c.reportedDate,
      policyInceptionDate: c.policyInceptionDate,
      amountClaimed: c.amountClaimed,
      amountBenchmark: c.amountBenchmark,
      policeAttendedClaimed: c.policeAttendedClaimed,
      location: {
        policeForce: untrusted(c.location.policeForce),
        roadType: untrusted(c.location.roadType),
        speedLimit: c.location.speedLimit,
        junctionDetail: untrusted(c.location.junctionDetail),
        lightConditions: untrusted(c.location.lightConditions),
        weather: untrusted(c.location.weather),
        postcodeDistrict: untrusted(c.location.postcodeDistrict),
      },
      claimant: {
        id: c.claimant.id,
        name: untrusted(c.claimant.name),
        dobYear: c.claimant.dobYear,
        postcodeDistrict: untrusted(c.claimant.postcodeDistrict),
      },
      vehicle: {
        reg: untrusted(c.vehicle.reg),
        make: untrusted(c.vehicle.make),
        model: untrusted(c.vehicle.model),
        modelYear: c.vehicle.modelYear,
        declaredOccupants: c.vehicle.declaredOccupants,
        injuredCount: c.vehicle.injuredCount,
      },
      repairer: supplier(c.repairer),
      solicitor: supplier(c.solicitor),
      payeeName: untrusted(c.payeeName),
      ringId: c.ringId,
      missingFields: missingFields(c),
      narrative: untrusted(c.narrative),
      documents: c.documents.map((d) => ({ id: d.id, kind: d.kind, title: untrusted(d.title), text: untrusted(d.text) })),
      injection: { flagged: findings.length > 0, count: findings.length, findings },
    };
  },
  summarise: (o) =>
    `${o.caseId}: ${o.claimType}, ${fmtGbp(o.amountClaimed)} claimed against a ${fmtGbp(o.amountBenchmark)} benchmark` +
    `${o.ringId === null ? "" : `, in ${o.ringId}`}${o.injection.flagged ? `, ${o.injection.count} instruction-like pattern(s) flagged` : ""}`,
});
