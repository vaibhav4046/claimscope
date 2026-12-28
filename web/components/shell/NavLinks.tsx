"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { SHEETS } from "@/lib/nav";

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Case files live under /case, which belongs to the triage sheet. */
function sheetPath(pathname: string): string {
  return pathname.startsWith("/case/") ? "/triage" : pathname;
}

export function NavLinks() {
  const pathname = sheetPath(usePathname());
  // The panel is open for one pathname only, so navigating closes it without an effect.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === pathname;
  const setOpen = (next: boolean) => setOpenFor(next ? pathname : null);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenFor(null);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <nav aria-label="Sheets" className="hidden h-full lg:block">
        <ul className="flex h-full items-stretch gap-1">
          {SHEETS.map((sheet) => {
            const current = isCurrent(pathname, sheet.href);
            return (
              <li key={sheet.href} className="flex">
                <Link
                  href={sheet.href}
                  aria-current={current ? "page" : undefined}
                  className={`flex items-center border-b-2 px-3 text-sm font-medium no-underline transition-colors ${
                    current
                      ? "border-signal text-ink"
                      : "border-transparent text-ink-2 hover:border-rule-strong hover:text-ink"
                  }`}
                >
                  {sheet.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-9 items-center gap-2 rounded-control border border-rule-strong px-3 text-sm font-medium text-ink lg:hidden"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "close" : "menu"} size={16} />
        <span className="max-[359px]:sr-only">Sheets</span>
      </button>

      <nav
        id={panelId}
        aria-label="Sheets, small screens"
        hidden={!open}
        className="absolute inset-x-0 top-full z-40 border-b border-rule-strong bg-paper lg:hidden"
      >
        <ul className="page-frame divide-y divide-rule py-1">
          {SHEETS.map((sheet) => {
            const current = isCurrent(pathname, sheet.href);
            return (
              <li key={sheet.href}>
                <Link
                  href={sheet.href}
                  aria-current={current ? "page" : undefined}
                  className="flex items-baseline justify-between gap-4 py-3 text-ink no-underline"
                >
                  <span className={`text-base ${current ? "font-semibold" : "font-medium"}`}>{sheet.label}</span>
                  <span className="text-xs text-ink-3">{sheet.summary}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
