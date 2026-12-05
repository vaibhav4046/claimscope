export interface SheetNavItem {
  id: string;
  label: string;
}

/** In-page anchors for a long sheet. Plain links, so they work without script and in history. */
export function SheetNav({ items }: { items: readonly SheetNavItem[] }) {
  return (
    <nav aria-label="On this sheet" className="page-frame mt-10">
      <ol className="flex flex-wrap gap-x-1 gap-y-1 border-y border-rule py-1.5 text-sm">
        {items.map((item, index) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              className="inline-flex min-h-9 items-center gap-2 px-2.5 text-ink-2 no-underline hover:text-ink hover:underline"
            >
              <span className="num text-xs text-ink-3">{String(index + 1).padStart(2, "0")}</span>
              {item.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
