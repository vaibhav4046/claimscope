import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { httpUrlOrNull } from "./external-url";

interface ExternalLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
}

/** A link to a source outside this app: new tab, no opener, and a spoken warning that it leaves. */
export function ExternalLink({ href, children, className = "" }: ExternalLinkProps) {
  const safe = httpUrlOrNull(href);
  if (safe === null) return <span className={className}>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <Icon name="external" size={12} className="ml-1 inline-block align-[-1px]" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
