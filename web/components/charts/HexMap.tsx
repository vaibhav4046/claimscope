"use client";

import { useMemo, useState, type PointerEvent, type ReactNode } from "react";
import { formatInt } from "@/lib/format";
import { bucketRanges, rampColor } from "@/lib/overview/density";
import {
  bucketPaths,
  cellLookup,
  cellOutline,
  cellWidthKm,
  formatLatitude,
  formatLongitude,
  formatPosition,
  graticule,
  layoutHexes,
  type HexCell,
  type HexInput,
  type HexLayout,
} from "@/lib/overview/hexgrid";

/*
 * Hex density map of police-recorded collisions. There is no base map: the cells themselves draw
 * the coast and the road network. Importers: components/overview/CollisionSheet.tsx.
 * Input: Stats19Summary["hexes"], laid out by lib/overview/hexgrid.ts. The cells are drawn as a few
 * colour-bucket paths, never one element per cell, and the pointer readout uses a spatial lookup.
 */
const LAYOUT = { width: 300, margin: { top: 8, right: 6, bottom: 20, left: 38 } } as const;
const REVEAL_STEP_MS = 70;
const ACTIVE_STROKE = 1.4;

interface HexMapProps {
  hexes: readonly HexInput[];
  /** For example "2021 to 2024". */
  periodLabel: string;
  /** Marginalia set under the legend, such as the police force bars. Rendered on the server. */
  children?: ReactNode;
}

function Frame({ layout }: { layout: HexLayout }) {
  const { margin, width, height } = layout;
  const { parallels, meridians } = useMemo(() => graticule(layout), [layout]);
  const right = width - margin.right;
  const bottom = height - margin.bottom;
  return (
    <g>
      <rect
        x={margin.left}
        y={margin.top}
        width={right - margin.left}
        height={bottom - margin.top}
        className="fill-raised stroke-rule-strong"
        strokeWidth={1}
      />
      <g className="stroke-rule" strokeWidth={0.6}>
        {parallels.map((line) => (
          <line key={`p${line.value}`} x1={margin.left} x2={right} y1={line.position} y2={line.position} />
        ))}
        {meridians.map((line) => (
          <line key={`m${line.value}`} x1={line.position} x2={line.position} y1={margin.top} y2={bottom} />
        ))}
      </g>
      <g className="num fill-ink-3" fontSize={10}>
        {parallels.map((line) => (
          <text
            key={`pl${line.value}`}
            x={margin.left - 5}
            y={line.position}
            textAnchor="end"
            dominantBaseline="central"
          >
            {formatLatitude(line.value)}
          </text>
        ))}
        {meridians.map((line) => (
          <text key={`ml${line.value}`} x={line.position} y={bottom + 13} textAnchor="middle">
            {formatLongitude(line.value)}
          </text>
        ))}
      </g>
    </g>
  );
}

function Swatch({ step, steps }: { step: number; steps: number }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" className="shrink-0">
      <path d="M8 1 14 4.5v7L8 15 2 11.5v-7Z" style={{ fill: rampColor(step, steps) }} />
    </svg>
  );
}

function Legend({ layout, activeBucket }: { layout: HexLayout; activeBucket: number | undefined }) {
  const ranges = bucketRanges(layout.bounds, layout.maxCount);
  const cellsIn = ranges.map((_, bucket) => layout.cells.filter((cell) => cell.bucket === bucket).length);
  return (
    <ul aria-label="Collisions per cell, by colour band" className="mt-1 space-y-px">
      {ranges
        .map((range, bucket) => ({ range, bucket }))
        .reverse()
        .map(({ range, bucket }) => (
          <li
            key={bucket}
            className={`flex items-center gap-2 px-1.5 py-0.5 text-xs ${
              bucket === activeBucket ? "bg-paper-2 font-semibold text-ink" : "text-ink-2"
            }`}
          >
            <Swatch step={bucket} steps={ranges.length} />
            <span className="num">
              {range.from === range.to ? formatInt(range.from) : `${formatInt(range.from)} to ${formatInt(range.to)}`}
            </span>
            <span className="num ml-auto text-ink-3">{formatInt(cellsIn[bucket])} cells</span>
          </li>
        ))}
    </ul>
  );
}

function Readout({ layout, cell, periodLabel }: { layout: HexLayout; cell: HexCell | null; periodLabel: string }) {
  return (
    <div className="min-h-[5.75rem] border-l-2 border-ink pl-3">
      <p className="label">Pointer readout</p>
      {cell ? (
        <>
          <p className="mt-1 leading-none">
            <span className="num text-2xl font-medium">{formatInt(cell.count)}</span>
            <span className="ml-1.5 text-sm text-ink-2">collisions, {periodLabel}</span>
          </p>
          <p className="num mt-1.5 text-xs text-ink-3">
            near {formatPosition(cell.lon, cell.lat)}, colour band {cell.bucket + 1} of {layout.bounds.length}
          </p>
        </>
      ) : (
        <p className="mt-1 max-w-[30ch] text-sm text-ink-2">Move over the map, or tap it, to read one cell.</p>
      )}
    </div>
  );
}

function describeMap(layout: HexLayout, periodLabel: string): string {
  const km = Math.round(cellWidthKm(layout));
  return (
    `Map of Great Britain drawn only from police-recorded collisions, ${periodLabel}. ` +
    `${formatInt(layout.cells.length)} hexagonal cells, each about ${km} km across. Darker cells hold more collisions, ` +
    `up to ${formatInt(layout.maxCount)} in the densest. The table that follows the map lists the police forces with the most collisions.`
  );
}

type CellFinder = (x: number, y: number) => HexCell | undefined;

/**
 * A screen position becomes viewBox coordinates through the SVG's own matrix, so letterboxing and
 * page zoom are handled by the browser instead of by hand.
 */
function useActiveCell(find: CellFinder) {
  const [active, setActive] = useState<HexCell | null>(null);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const spot = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    setActive(find(spot.x, spot.y) ?? null);
  };
  // A finger lifting also fires leave; keep the tapped cell readable until the next tap.
  const leave = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse") setActive(null);
  };
  return { active, pick, leave };
}

interface MapSvgProps {
  layout: HexLayout;
  paths: readonly string[];
  active: HexCell | null;
  label: string;
  onPick: (event: PointerEvent<SVGSVGElement>) => void;
  onLeave: (event: PointerEvent<SVGSVGElement>) => void;
}

function MapSvg({ layout, paths, active, label, onPick, onLeave }: MapSvgProps) {
  const height = layout.height.toFixed(1);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${layout.width} ${height}`}
      className="block h-[min(78vh,39rem)] w-auto max-w-full shrink-0 touch-pan-y"
      style={{ aspectRatio: `${layout.width} / ${height}` }}
      onPointerMove={onPick}
      onPointerDown={onPick}
      onPointerLeave={onLeave}
    >
      <Frame layout={layout} />
      {paths.map((path, bucket) => (
        <path
          key={bucket}
          d={path}
          className="motion-safe:animate-[draw-in_240ms_var(--ease-out)_both]"
          style={{ fill: rampColor(bucket, paths.length), animationDelay: `${bucket * REVEAL_STEP_MS}ms` }}
        />
      ))}
      {active ? (
        <path
          d={cellOutline(layout, active)}
          fill="none"
          className="stroke-ink"
          strokeWidth={ACTIVE_STROKE}
          pointerEvents="none"
        />
      ) : null}
    </svg>
  );
}

interface SidebarProps {
  layout: HexLayout;
  active: HexCell | null;
  periodLabel: string;
  children?: ReactNode;
}

function Sidebar({ layout, active, periodLabel, children }: SidebarProps) {
  return (
    <div className="min-w-[15rem] flex-1 space-y-6">
      <Readout layout={layout} cell={active} periodLabel={periodLabel} />
      <div>
        <p className="label">Collisions per cell</p>
        <Legend layout={layout} activeBucket={active?.bucket} />
        <p className="mt-2 text-xs text-ink-3">
          Each cell is about {Math.round(cellWidthKm(layout))} km across. Bands hold unequal numbers of cells on
          purpose, so the few densest cells stay visible.
        </p>
      </div>
      {children}
    </div>
  );
}

export function HexMap({ hexes, periodLabel, children }: HexMapProps) {
  const layout = useMemo(() => layoutHexes(hexes, LAYOUT), [hexes]);
  const paths = useMemo(() => bucketPaths(layout), [layout]);
  const find = useMemo(() => cellLookup(layout), [layout]);
  const { active, pick, leave } = useActiveCell(find);
  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
      <MapSvg
        layout={layout}
        paths={paths}
        active={active}
        label={describeMap(layout, periodLabel)}
        onPick={pick}
        onLeave={leave}
      />
      <Sidebar layout={layout} active={active} periodLabel={periodLabel}>
        {children}
      </Sidebar>
    </div>
  );
}
