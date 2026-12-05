import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/nav";

export const alt = `${SITE_NAME}: investigation desk for UK motor claims`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0e1b2d";
const PAPER = "#f2f8fb";
const RULE = "#7c8891";
const SIGNAL = "#cc1c00";
const MUTED = "#364355";

/** Title block as share card: wordmark, one line of purpose, and the three provenance cells. */
export default function OpenGraphImage() {
  const cells = ["Real: DfT collisions, UK and US sanctions, statutes", "Simulated: 240,000 motor claims", "A person decides"];
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: PAPER,
          color: INK,
          padding: 64,
          fontFamily: "Georgia, serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="64" height="64" viewBox="0 0 26 26">
            <path d="M13 2.2 22.4 7.6v10.8L13 23.8 3.6 18.4V7.6L13 2.2Z" fill="none" stroke={INK} strokeWidth="1.5" />
            <path d="M13 8.2 17.4 10.8v5.2L13 18.6 8.6 16V10.8L13 8.2Z" fill={SIGNAL} />
          </svg>
          <div style={{ fontSize: 52, letterSpacing: -1 }}>{SITE_NAME}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 84, lineHeight: 1.02, letterSpacing: -2, maxWidth: 980 }}>
            Which claims deserve a person&apos;s hour, and why.
          </div>
          <div style={{ fontSize: 30, color: MUTED, maxWidth: 900, fontFamily: "Helvetica, Arial, sans-serif" }}>
            An investigation harness for UK motor claims: a fixed policy decides, the numbers are re-checked against the evidence, a person approves.
          </div>
        </div>
        <div style={{ display: "flex", border: `2px solid ${RULE}`, fontFamily: "Helvetica, Arial, sans-serif" }}>
          {cells.map((cell, index) => (
            <div
              key={cell}
              style={{
                flex: 1,
                padding: "14px 20px",
                fontSize: 22,
                borderLeft: index === 0 ? "none" : `2px solid ${RULE}`,
                color: INK,
              }}
            >
              {cell}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
