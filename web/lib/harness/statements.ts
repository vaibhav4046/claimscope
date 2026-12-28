/**
 * Templated findings. Every statement is built from one evidence entry's data, with numbers
 * formatted by numfmt, so its numbers come from the evidence by construction and the verifier can
 * re-derive the whole statement. Statements never quote narrative or document text and never print
 * a policy constant that is not in the cited evidence. The one claim-supplied string they carry is
 * the payee name in the sanctions finding, which the UI renders as plain text.
 */
import type { Finding, Severity } from "../contracts";
import { STRONG_LINK_KINDS, STRONG_SCENARIO_COUNT } from "./constants";
import { fmtGbp, fmtNum, fmtPct, fmtProbability } from "./numfmt";
import type { Assessment, FamilyId } from "./signals";
import { ringIsStrong } from "./signals";

const sign = (n: number): string => (n >= 0 ? "+" : "-");

function injectionFindings(a: Assessment): Finding[] {
  const view = a.caseView;
  if (view === undefined || !view.out.injection.flagged) return [];
  const patterns = [...new Set(view.out.injection.findings.map((f) => f.pattern))].join(", ");
  return [
    {
      statement: `${view.out.injection.count} instruction-like pattern(s) (${patterns}) found in the claim text; the text was quoted as data and ignored.`,
      severity: "info",
      evidenceIds: [view.id],
    },
  ];
}

/** What the claim is, so even an investigation that gathered nothing else has a finding built from evidence. */
function caseFindings(a: Assessment): Finding[] {
  const view = a.caseView;
  if (view === undefined) return [];
  const { caseId, claimType, amountClaimed, lossDate } = view.out;
  const kind = claimType.replaceAll("_", " ");
  return [{ statement: `Claim ${caseId} is ${/^[aeiou]/i.test(kind) ? "an" : "a"} ${kind} claim for ${fmtGbp(amountClaimed)} with a loss date of ${lossDate}.`, severity: "info", evidenceIds: [view.id] }];
}

function modelFindings(a: Assessment): Finding[] {
  if (a.score === undefined) return [];
  const { id, out } = a.score;
  const lead = out.topContributions[0];
  const driver = lead === undefined ? "" : `; the largest driver is ${lead.feature} (${sign(lead.contribution)}${fmtNum(Math.abs(lead.contribution))} log-odds)`;
  const severity: Severity = out.band === "critical" || out.band === "high" ? "high" : out.band === "medium" ? "medium" : "info";
  return [
    {
      statement: `Calibrated fraud probability is ${fmtProbability(out.probability)} (band ${out.band}, conformal ${out.conformal}), expected loss ${fmtGbp(out.expectedLoss)}${driver}.`,
      severity,
      evidenceIds: [id],
    },
  ];
}

function scenarioFindings(a: Assessment): Finding[] {
  if (a.scenarios === undefined) return [];
  const { id, out } = a.scenarios;
  if (out.firedCount === 0) {
    return [{ statement: `No rule scenario fired (${out.firedCount} of ${out.total}).`, severity: "info", evidenceIds: [id] }];
  }
  const codes = out.scenarios.filter((s) => s.fired).map((s) => s.code).join(", ");
  const severity: Severity = out.strongCount >= STRONG_SCENARIO_COUNT ? "high" : out.strongCount >= 1 ? "medium" : "low";
  return [
    {
      statement: `${out.firedCount} of ${out.total} rule scenarios fired (${out.strongCount} strong): ${codes}.`,
      severity,
      evidenceIds: [id],
    },
  ];
}

function networkFindings(a: Assessment): Finding[] {
  if (a.ring === undefined) return [];
  const { id, out } = a.ring;
  if (!out.inRing) {
    return [{ statement: "Not linked to any other claim by a shared contact, bank account, vehicle or address.", severity: "info", evidenceIds: [id] }];
  }
  if (out.weakLinksOnly) {
    return [
      {
        statement: `Shares an address or supplier with other claims in ${out.ringId} (${out.size} claims) but has no phone, email, bank or vehicle link; a weak link is not counted as a fraud signal.`,
        severity: "info",
        evidenceIds: [id],
      },
    ];
  }
  if (!ringIsStrong(out)) {
    return [
      {
        statement: `Linked to ${out.ringId} (${out.size} claims) by strong links, but ring risk is only ${fmtPct(out.score)}, too low to count as a network signal.`,
        severity: "info",
        evidenceIds: [id],
      },
    ];
  }
  const links = STRONG_LINK_KINDS.filter((k) => (out.linkSummary[k] ?? 0) > 0)
    .map((k) => `${k} ${out.linkSummary[k]}`)
    .join(", ");
  return [
    {
      statement: `Part of ${out.ringId}: ${out.size} claims, ${fmtGbp(out.totalClaimed)} claimed in total, ring risk ${fmtPct(out.score)}; strong links: ${links}.`,
      severity: "high",
      evidenceIds: [id],
    },
  ];
}

function collisionFindings(a: Assessment): Finding[] {
  if (a.collision === undefined) return [];
  const { id, out } = a.collision;
  if (out.conclusion === "matched") {
    const days = Math.abs(out.daysDiff ?? 0);
    return [
      {
        statement: `A STATS19 collision matches the claimed loss (${fmtNum(out.distanceM ?? 0, 0)} m away, ${days} day(s) apart, ${out.severity} severity).`,
        severity: "info",
        evidenceIds: [id],
      },
    ];
  }
  if (out.conclusion === "not_found") {
    return [
      {
        statement: `No STATS19 collision within ${out.toleranceM} m and ${out.toleranceDays} day of the claimed loss, although this injury claim asserts police attendance.`,
        severity: "high",
        evidenceIds: [id],
      },
    ];
  }
  return [
    {
      statement: "No collision check applies: STATS19 holds injury collisions only, so a missing record is not evidence for this claim.",
      severity: "info",
      evidenceIds: [id],
    },
  ];
}

function plausibilityFindings(a: Assessment): Finding[] {
  if (a.plausibility === undefined || a.plausibility.out.verdict === "not_applicable") return [];
  const { id, out } = a.plausibility;
  const tail = fmtPct(out.statsTailShare ?? 0);
  if (out.verdict === "impossible") {
    return [{ statement: `${out.injuredCount} injured against ${out.declaredOccupants} declared occupants.`, severity: "high", evidenceIds: [id] }];
  }
  if (out.verdict === "implausible") {
    return [
      {
        statement: `${out.injuredCount} injured among ${out.declaredOccupants} occupants; only ${tail} of STATS19 cars had that many casualties or more.`,
        severity: "high",
        evidenceIds: [id],
      },
    ];
  }
  return [
    {
      statement: `${out.injuredCount} injured among ${out.declaredOccupants} occupants is plausible: ${tail} of STATS19 cars had that many casualties or more.`,
      severity: "info",
      evidenceIds: [id],
    },
  ];
}

export function screeningFindings(a: Assessment): Finding[] {
  if (a.screen === undefined) return [];
  const { id, out } = a.screen;
  const top = out.matches[0];
  if (out.assessment === "clear" || top === undefined) {
    return [{ statement: `Payee screening found no match above the review threshold (top score ${fmtNum(out.topScore)}).`, severity: "info", evidenceIds: [id] }];
  }
  const where = `${top.primaryName} (${top.list} list, score ${fmtNum(top.score)})`;
  if (out.assessment === "confirmed_hit") {
    return [{ statement: `Payee ${out.request.name} matches ${where} and no date of birth or country contradicts it.`, severity: "high", evidenceIds: [id] }];
  }
  if (out.assessment === "name_collision") {
    const differs = top.dobMatch === false ? "the date of birth" : "the country";
    return [
      {
        statement: `Payee name matches ${where}, but ${differs} differs; treated as a name collision and not counted as a sanctions signal.`,
        severity: "info",
        evidenceIds: [id],
      },
    ];
  }
  return [
    {
      statement: `Payee name resembles ${where}; the available identifiers neither confirm nor rule it out.`,
      severity: "medium",
      evidenceIds: [id],
    },
  ];
}

function precedentFindings(a: Assessment): Finding[] {
  if (a.similar === undefined || a.similar.out.returned === 0) return [];
  const { id, out } = a.similar;
  const strong = a.strongFamilies.includes("precedent");
  return [
    {
      statement: `${out.fraudCount} of the ${out.returned} most similar train-split precedents were labelled fraud (closest similarity ${fmtNum(out.maxSimilarity)}, ${out.nearDuplicates} near duplicate(s)).`,
      severity: strong ? "high" : out.fraudCount > 0 ? "low" : "info",
      evidenceIds: [id],
    },
  ];
}

/** Findings for one signal family, used to justify a referral. */
export function familyFindings(a: Assessment, family: FamilyId): Finding[] {
  switch (family) {
    case "claim_features":
      return [...modelFindings(a), ...scenarioFindings(a)];
    case "network":
      return networkFindings(a);
    case "external_record":
      return collisionFindings(a);
    case "plausibility":
      return plausibilityFindings(a);
    case "precedent":
      return precedentFindings(a);
  }
}

/** Every finding the evidence supports, in a fixed reading order. */
export function buildFindings(a: Assessment): Finding[] {
  return [
    ...caseFindings(a),
    ...injectionFindings(a),
    ...modelFindings(a),
    ...scenarioFindings(a),
    ...networkFindings(a),
    ...collisionFindings(a),
    ...plausibilityFindings(a),
    ...screeningFindings(a),
    ...precedentFindings(a),
  ];
}
