import { Provenance, type ProvenanceKind } from "@/components/ui/Provenance";

interface Row {
  thing: string;
  kind: ProvenanceKind;
  note: string;
}

const ROWS: readonly Row[] = [
  {
    thing: "Police-recorded collisions (STATS19)",
    kind: "real",
    note: "Department for Transport records, used as published and aggregated for the charts. Injury collisions only, so no record proves little for a damage-only claim.",
  },
  {
    thing: "UK and US sanctions lists",
    kind: "real",
    note: "Entries as published by the lists. The name-matching scores are this project's own.",
  },
  {
    thing: "Statute text",
    kind: "real",
    note: "Provisions cut into chunks for search, each linking to its source on legislation.gov.uk.",
  },
  {
    thing: "Claims, people, addresses, phones, emails and bank ids",
    kind: "simulated",
    note: "Generated. No real person or account appears anywhere on this site.",
  },
  {
    thing: "Narratives and documents",
    kind: "simulated",
    note: "Written from templates, including the trap cases that carry instruction-like text.",
  },
  {
    thing: "Fraud labels and patterns",
    kind: "simulated",
    note: "Injected by the simulator, which is why a truth reveal exists. Real claims have no such label.",
  },
  {
    thing: "Scores, contributions, conformal labels, rings",
    kind: "model",
    note: "Computed by the detection stack on the simulated claims.",
  },
  {
    thing: "Investigator traces and reports",
    kind: "model",
    note: "Produced by the harness over tool results, and checked before they are shown.",
  },
  {
    thing: "Sanctions panel on the overview",
    kind: "live",
    note: "Rebuilt by the refresh command from the published lists, with its own as-of date.",
  },
];

/** Every kind of thing on the site, with the tag that appears beside it wherever it is shown. */
export function RealVersusSimulated() {
  return (
    <div role="region" aria-label="What is real and what is simulated" tabIndex={0} className="overflow-x-auto">
      <table className="ledger min-w-[40rem]">
        <caption className="sr-only">Each kind of data on the site and whether it is real, simulated, model output or live</caption>
        <thead>
          <tr>
            <th scope="col">Thing</th>
            <th scope="col">Status</th>
            <th scope="col">What that means</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.thing}>
              <td className="font-medium text-ink">{row.thing}</td>
              <td className="whitespace-nowrap">
                <Provenance kind={row.kind} />
              </td>
              <td className="max-w-[60ch] text-ink-2">{row.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
