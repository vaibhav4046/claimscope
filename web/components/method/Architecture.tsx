interface Stage {
  name: string;
  where: string;
  body: string;
}

const STAGES: readonly Stage[] = [
  {
    name: "Public sources",
    where: "Raw files",
    body: "Collision records, sanctions lists and statutes are downloaded once. Each is recorded in a manifest with its address, licence and content hash.",
  },
  {
    name: "Pipeline",
    where: "Python, one package per stage",
    body: "Collision statistics, the claims simulator, sanctions indexing, the statute index and the models each run on their own and write JSON. Seeds are fixed, so a rebuild gives the same files.",
  },
  {
    name: "Contracts",
    where: "Zod schemas",
    body: "Every artifact is validated as it is loaded. A stale or malformed file fails loudly and names itself, and a page then says the data is missing instead of showing a guess.",
  },
  {
    name: "Libraries",
    where: "TypeScript, no database",
    body: "Scoring replays the stored trees, screening and statute search run over the indexes, and the investigator harness calls typed tools over the same artifacts. A planner chooses the steps, a fixed policy turns the evidence into the recommendation, and fixed code builds the report.",
  },
  {
    name: "This site",
    where: "Next.js, server components first",
    body: "Pages read the artifacts on the server. Script runs only for the forms, the what-if panel, the investigator and the graph. No tracking, a strict content security policy, rate-limited POST routes.",
  },
];

/** The line a figure travels from a public file to a pixel, as a numbered rule rather than a box diagram. */
export function Architecture() {
  return (
    <ol className="border-t border-ink">
      {STAGES.map((stage, index) => (
        <li key={stage.name} className="grid gap-x-8 gap-y-1 border-b border-rule py-4 md:grid-cols-[3rem_minmax(0,14rem)_minmax(0,1fr)]">
          <span className="num text-sm text-ink-3">{String(index + 1).padStart(2, "0")}</span>
          <div>
            <h3 className="font-serif text-lg leading-tight text-ink">{stage.name}</h3>
            <p className="label mt-1">{stage.where}</p>
          </div>
          <p className="max-w-[64ch] text-sm text-ink-2">{stage.body}</p>
        </li>
      ))}
    </ol>
  );
}
