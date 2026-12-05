"use client";

/** Last-resort boundary when the root layout itself fails. Carries its own minimal styling. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-GB">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "3rem", color: "#0e1b2d", background: "#f2f8fb" }}>
        <h1 style={{ fontFamily: "Georgia, serif", fontWeight: 500 }}>ClaimScope could not load</h1>
        <p style={{ maxWidth: "60ch" }}>
          Something failed before the page could be drawn. Nothing was changed. Reload the page, or try again.
        </p>
        <button type="button" onClick={reset} style={{ padding: "0.5rem 1rem", font: "inherit" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
