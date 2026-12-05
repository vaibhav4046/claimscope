import { JUMP_LINKS, type JumpLink } from "./anchors";

function JumpItems({ links, depth }: { links: readonly JumpLink[]; depth: 0 | 1 }) {
  return (
    <ul className={depth === 0 ? "space-y-1.5" : "mt-1 space-y-0.5 border-s border-rule ps-3"}>
      {links.map((link) => (
        <li key={link.id}>
          <a
            href={`#${link.id}`}
            className={`block py-0.5 text-sm no-underline hover:underline ${depth === 0 ? "font-semibold text-ink" : "text-ink-2"}`}
          >
            {link.label}
          </a>
          {link.children ? <JumpItems links={link.children} depth={1} /> : null}
        </li>
      ))}
    </ul>
  );
}

/** Sticky jump list in the left margin at lg and above. Plain anchors, no script. */
export function OnThisPage() {
  return (
    <aside className="hidden lg:block">
      <div className="sticky top-[calc(var(--masthead-h)+1.5rem)] max-h-[calc(100dvh-var(--masthead-h)-3rem)] overflow-y-auto pe-2">
        <nav aria-label="On this page">
          <p className="label mb-3 border-b border-ink pb-2">On this page</p>
          <JumpItems links={JUMP_LINKS} depth={0} />
        </nav>
      </div>
    </aside>
  );
}

/** The same list as a native disclosure below lg, where there is no margin to hold it. */
export function OnThisPageCompact() {
  return (
    <details className="mb-10 border border-rule-strong bg-raised lg:hidden">
      <summary className="flex min-h-11 items-center px-4 text-sm font-semibold text-ink">On this page</summary>
      <nav aria-label="On this page" className="border-t border-rule px-4 py-3">
        <JumpItems links={JUMP_LINKS} depth={0} />
      </nav>
    </details>
  );
}
