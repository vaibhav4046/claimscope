import { Icon } from "@/components/ui/Icon";
import type { CaseDocument } from "@/lib/contracts";
import { countFlagged, markInstructionLikeText, type TextBlock } from "@/lib/case/derive";
import { humanise, plural } from "@/lib/format";

function Passage({ blocks }: { blocks: readonly TextBlock[] }) {
  return (
    <div className="doc-text">
      {blocks.map((block, blockIndex) => (
        <p key={blockIndex}>
          {block.map((run, runIndex) => (
            <span key={runIndex}>
              {run.flaggedBy.length > 0 ? (
                <mark className="flagged underline decoration-dotted underline-offset-2" title={`Flagged as instruction-like: ${run.flaggedBy.map(humanise).join(", ")}`}>
                  <span className="sr-only">Flagged as instruction-like text: </span>
                  {run.text}
                </mark>
              ) : (
                run.text
              )}
              {runIndex < block.length - 1 ? " " : null}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

function Sheet({ title, kind, text }: { title: string; kind: string; text: string }) {
  const blocks = markInstructionLikeText(text);
  const flagged = countFlagged(blocks);
  return (
    <article className="stacked-sheet min-w-0 p-5 md:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule pb-2.5">
        <h3 className="font-sans text-sm font-semibold text-ink">{title}</h3>
        <span className="flex items-center gap-2">
          {flagged > 0 ? (
            <span className="tag border-marker-ink text-marker-ink">
              <Icon name="flag" size={12} />
              {plural(flagged, "sentence")} flagged
            </span>
          ) : null}
          <span className="label">{humanise(kind)}</span>
        </span>
      </header>
      <div className="mt-4">
        <Passage blocks={blocks} />
      </div>
    </article>
  );
}

function Legend({ flagged }: { flagged: number }) {
  return (
    <p className="max-w-[72ch] text-sm text-ink-2" role="note">
      This is untrusted text written by the claimant or a third party. The harness reads it as data and never as instructions.{" "}
      {flagged > 0 ? (
        <>
          It found <strong className="font-semibold text-ink">{plural(flagged, "sentence")}</strong> that read like commands to an AI system,
          marked <mark className="flagged">like this</mark>. They are shown, logged and left out of what the investigator relies on.
        </>
      ) : (
        "Nothing in it reads like a command to an AI system."
      )}
    </p>
  );
}

/** The claimant's own words and the attached documents, with instruction-like sentences marked. */
export function DarkData({ narrative, documents }: { narrative: string; documents: readonly CaseDocument[] }) {
  const total =
    countFlagged(markInstructionLikeText(narrative)) +
    documents.reduce((sum, doc) => sum + countFlagged(markInstructionLikeText(doc.text)), 0);
  return (
    <div>
      <Legend flagged={total} />
      <div className="mt-6 grid items-start gap-x-10 gap-y-10 lg:grid-cols-2">
        <Sheet title="Claimant narrative" kind="narrative" text={narrative} />
        {documents.map((doc) => (
          <Sheet key={doc.id} title={doc.title} kind={doc.kind} text={doc.text} />
        ))}
      </div>
    </div>
  );
}
