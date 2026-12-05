import type { Metadata } from "next";
import Link from "next/link";
import { SHEETS } from "@/lib/nav";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="page-frame pt-14 md:pt-20">
      <p className="label">Error 404</p>
      <h1 className="page-title mt-2">No sheet at this address</h1>
      <p className="mt-4 max-w-[58ch] text-md text-ink-2">
        The link may be old, or a case number may be mistyped. Case numbers look like CLM-000123 and belong to the
        simulated claims book.
      </p>
      <ul className="mt-8 grid max-w-3xl gap-x-10 border-t border-ink sm:grid-cols-2">
        {SHEETS.map((sheet) => (
          <li key={sheet.href} className="border-b border-rule">
            <Link href={sheet.href} className="flex items-baseline justify-between gap-4 py-3 no-underline">
              <span className="font-medium text-ink">{sheet.label}</span>
              <span className="text-xs text-ink-3">{sheet.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
