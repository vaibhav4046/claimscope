import type { NodeKind } from "@/lib/contracts/common";
import type { LinkStrength } from "./ring-kinds";
import { markPoints, SHAPE_OF_KIND } from "./mark-geometry";

/**
 * Link style carries strength without colour: thick solid, thin solid, dashed. Ink tiers darken
 * with strength so the hierarchy also reads in greyscale.
 */
export const LINK_STYLE: Record<LinkStrength, { className: string; width: number; dash: string | undefined }> = {
  strong: { className: "stroke-ink", width: 2.4, dash: undefined },
  medium: { className: "stroke-ink-2", width: 1.3, dash: undefined },
  weak: { className: "stroke-ink-3", width: 1.3, dash: "5 4" },
};

interface LinkLineProps {
  strength: LinkStrength;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  className?: string;
}

export function LinkLine({ strength, x1, y1, x2, y2, className = "" }: LinkLineProps) {
  const style = LINK_STYLE[strength];
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      strokeWidth={style.width}
      strokeDasharray={style.dash}
      strokeLinecap="butt"
      className={`${style.className} ${className}`}
    />
  );
}

interface NodeMarkProps {
  kind: NodeKind;
  x: number;
  y: number;
  r: number;
  /** The claim whose case file is open: heavier outline and an outer ring. */
  current?: boolean;
}

/** The shape for a node kind. Claims are filled discs, shared items are hollow polygons, suppliers solid marks. */
export function NodeMark({ kind, x, y, r, current = false }: NodeMarkProps) {
  const shape = SHAPE_OF_KIND[kind];
  if (shape === "disc") {
    return (
      <g>
        {current ? <circle cx={x} cy={y} r={r + 5} className="fill-none stroke-ink" strokeWidth={1.5} /> : null}
        <circle cx={x} cy={y} r={r} className={`fill-data ${current ? "stroke-ink" : "stroke-paper"}`} strokeWidth={current ? 3 : 1.5} />
      </g>
    );
  }
  if (shape === "ring") {
    return <circle cx={x} cy={y} r={r - 1.5} className="fill-paper stroke-ink" strokeWidth={3} />;
  }
  const points = markPoints(shape, r) ?? "";
  const solid = shape === "plus" || shape === "saltire";
  return (
    <polygon
      points={points}
      transform={`translate(${x} ${y})`}
      strokeWidth={1.8}
      strokeLinejoin="round"
      className={solid ? "fill-ink-2 stroke-ink-2" : "fill-paper stroke-ink-2"}
    />
  );
}

interface HaloTextProps {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  children: string;
  /** Mono for ids and numbers, sans for words. */
  mono?: boolean;
  className?: string;
}

/** SVG text with a paper-coloured halo so it stays legible where it crosses a line. */
export function HaloText({ x, y, anchor, children, mono = false, className = "fill-ink" }: HaloTextProps) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      dominantBaseline="central"
      className={`${mono ? "num" : "font-sans"} text-xs stroke-paper stroke-[3px] [paint-order:stroke] [stroke-linejoin:round] ${className}`}
    >
      {children}
    </text>
  );
}
