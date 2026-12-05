import { ExternalLink } from "@/components/screen/ExternalLink";
import { EmptyState } from "@/components/ui/States";
import type { Manifest } from "@/lib/contracts";
import { formatBytes, formatDate, formatInt } from "@/lib/format";

const HASH_PREVIEW = 12;

/** Every raw input with its address, retrieval date, licence and a content hash that pins the version used. */
export function SourcesTable({ manifest }: { manifest: Manifest | null }) {
  if (manifest === null) {
    return (
      <EmptyState title="The source manifest is not in this build">
        The manifest is written when the pipeline finishes and lists every raw input with its licence and hash. Run the pipeline
        stages, then rebuild the site.
      </EmptyState>
    );
  }
  return (
    <div role="region" aria-label="Data sources and licences" tabIndex={0} className="overflow-x-auto">
      <table className="ledger min-w-[56rem]">
        <caption className="sr-only">Data sources with licence, retrieval date, size and content hash</caption>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Licence</th>
            <th scope="col">Retrieved</th>
            <th scope="col" className="is-num">
              Rows
            </th>
            <th scope="col" className="is-num">
              Size
            </th>
            <th scope="col">SHA-256</th>
          </tr>
        </thead>
        <tbody>
          {manifest.sources.map((source) => (
            <tr key={source.id}>
              <td className="max-w-[22rem]">
                <ExternalLink href={source.url} className="font-medium">
                  {source.name}
                </ExternalLink>
                <span className="block text-xs text-ink-3">{source.attribution}</span>
              </td>
              <td className="max-w-[16rem] text-ink-2">{source.licence}</td>
              <td className="num whitespace-nowrap">{formatDate(source.retrievedAt)}</td>
              <td className="is-num num">{source.rows === null ? "n/a" : formatInt(source.rows)}</td>
              <td className="is-num num whitespace-nowrap">{formatBytes(source.bytes)}</td>
              <td className="num text-xs text-ink-3" title={source.sha256}>
                {source.sha256.slice(0, HASH_PREVIEW)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
