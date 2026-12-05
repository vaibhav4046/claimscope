"use client";

import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { cleanQuery } from "@/lib/triage/clean-query";

interface QueryFormProps {
  label: string;
  className?: string;
  children: ReactNode;
}

/**
 * A GET form that works without script. With script, the submit goes through the router with the
 * blank fields removed, so a filtered view has a short address that is safe to share.
 */
export function QueryForm({ label, className, children }: QueryFormProps) {
  const router = useRouter();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = cleanQuery(new FormData(event.currentTarget).entries()).toString();
    router.push(query ? `/triage?${query}` : "/triage");
  }
  return (
    <form method="get" action="/triage" role="search" aria-label={label} className={className} onSubmit={submit}>
      {children}
    </form>
  );
}
