import { Suspense } from "react";
import { SHEETS } from "@/lib/nav";
import Link from "next/link";
import { NavLinks } from "./NavLinks";
import { ThemeToggle } from "./ThemeToggle";
import { Wordmark } from "./Wordmark";

/** Static links shown while the client navigation hydrates, so the bar never jumps. */
function NavFallback() {
  return (
    <nav aria-label="Sheets" className="hidden h-full lg:block">
      <ul className="flex h-full items-stretch gap-1">
        {SHEETS.map((sheet) => (
          <li key={sheet.href} className="flex">
            <Link
              href={sheet.href}
              className="flex items-center border-b-2 border-transparent px-3 text-sm font-medium text-ink-2 no-underline"
            >
              {sheet.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Masthead() {
  return (
    <header className="sticky top-0 z-30 border-b border-rule-strong bg-paper">
      <div className="page-frame relative flex h-14 items-center justify-between gap-3 sm:gap-6">
        <div className="flex h-full items-center gap-3 sm:gap-8">
          <Wordmark />
          <Suspense fallback={<NavFallback />}>
            <NavLinks />
          </Suspense>
        </div>
        <div className="flex items-center gap-1 sm:gap-3">
          <span className="tag hidden xl:inline-flex">Simulated claims, real public data</span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
