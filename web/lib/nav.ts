export interface Sheet {
  readonly href: string;
  readonly label: string;
  readonly summary: string;
}

/** The sheets in the main navigation, in the order an investigator meets them. The case file is reached from the queue. */
export const SHEETS: readonly Sheet[] = [
  { href: "/", label: "Desk", summary: "What to open next and what is waiting" },
  { href: "/triage", label: "Triage", summary: "Ranked claims queue" },
  { href: "/network", label: "Network", summary: "Rings of linked claims" },
  { href: "/screen", label: "Screen", summary: "Sanctions screening of payees" },
  { href: "/law", label: "Law", summary: "Statute search" },
  { href: "/review", label: "Review", summary: "Corrections waiting for a reviewer" },
  { href: "/evals", label: "Evals", summary: "Scorecards, model metrics and traps" },
  { href: "/method", label: "Method", summary: "Sources, limits and how a recommendation is made" },
];

export const SITE_NAME = "ClaimScope";
export const SITE_TAGLINE = "An investigation desk for UK motor claims, built on public data and simulated claims.";

/** Where the site lives. Vercel sets the production URL variable; local runs use the dev origin. */
export function siteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!configured) return "http://localhost:3000";
  return configured.startsWith("http") ? configured : `https://${configured}`;
}
