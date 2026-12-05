import Link from "next/link";
import { SITE_NAME } from "@/lib/nav";

/** The mark is a hexagon cell with one filled sub-cell: the unit of the collision density map. */
export function Wordmark() {
  return (
    <Link
      href="/"
      className="group flex items-center gap-2.5 text-ink no-underline"
      aria-label={`${SITE_NAME}, overview`}
    >
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" focusable="false">
        <path
          d="M13 2.2 22.4 7.6v10.8L13 23.8 3.6 18.4V7.6L13 2.2Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M13 8.2 17.4 10.8v5.2L13 18.6 8.6 16V10.8L13 8.2Z" fill="var(--signal)" />
      </svg>
      <span className="font-serif text-[1.375rem] font-medium leading-none tracking-[-0.015em]">{SITE_NAME}</span>
    </Link>
  );
}
