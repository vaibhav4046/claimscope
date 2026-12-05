import type { ReactNode } from "react";

export interface TitleCell {
  label: string;
  value: ReactNode;
}

interface PageHeaderProps {
  title: string;
  /** One or two plain sentences saying what this sheet is for. */
  lede: ReactNode;
  /** The title block: provenance, as-of dates and scope of the sheet. */
  cells?: readonly TitleCell[];
}

/** Opens every sheet: page title, a plain lede, then the ruled title block. */
export function PageHeader({ title, lede, cells }: PageHeaderProps) {
  return (
    <header className="page-frame pb-2 pt-10 md:pt-14">
      <div className="grid items-end gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <h1 className="page-title">{title}</h1>
        <p className="max-w-[58ch] text-md leading-relaxed text-ink-2 lg:pb-1.5">{lede}</p>
      </div>
      {cells && cells.length > 0 ? (
        <dl className="titleblock mt-8">
          {cells.map((cell) => (
            <div key={cell.label}>
              <dt className="label">{cell.label}</dt>
              <dd className="mt-1 text-sm text-ink">{cell.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </header>
  );
}
