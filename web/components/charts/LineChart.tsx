import { scaleLinear, scaleSqrt, type ScaleLinear } from "d3-scale";
import {
  interpolateAt,
  linePath,
  markerPath,
  spreadLabels,
  ticksFor,
  type MarkerShape,
  type Point,
} from "@/lib/evals/chart-math";

/**
 * Line chart drawn as plain SVG with d3 scales. Series are told apart by dash pattern, marker shape
 * and a direct label at the line end, never by colour alone, and the palette stays in the slate-blue
 * and ink family. It draws at its natural size and scrolls sideways inside a region on narrow
 * screens, so the text never shrinks below 12px.
 */

export type SeriesTone = "data" | "data-2" | "ink" | "ink-2" | "ink-3";

const STROKE: Record<SeriesTone, string> = {
  data: "stroke-data",
  "data-2": "stroke-data-2",
  ink: "stroke-ink",
  "ink-2": "stroke-ink-2",
  "ink-3": "stroke-ink-3",
};

export interface LineSeries {
  id: string;
  /** Written at the right end of the line in place of a legend. */
  label: string;
  /** A point's size, when given, sets its marker radius (used for bin sizes). */
  points: readonly (Point & { size?: number })[];
  tone: SeriesTone;
  dash?: string;
  weight?: number;
  marker: MarkerShape;
  /** "points" marks every point; numbers mark where the curve crosses each x value. */
  markers: "points" | readonly number[];
}

export interface LineChartProps {
  /** Unique on the page. Links the accessible name and description to the drawing. */
  id: string;
  name: string;
  description: string;
  series: readonly LineSeries[];
  xDomain: readonly [number, number];
  yDomain: readonly [number, number];
  xTitle: string;
  yTitle: string;
  formatX: (value: number) => string;
  formatY: (value: number) => string;
  hLines?: readonly { value: number; label: string }[];
  diagonal?: { label: string };
  callout?: { x: number; y: number; label: string };
  width?: number;
  height?: number;
}

const MARGIN = { top: 32, right: 96, bottom: 48, left: 58 };
const MARKER_RADIUS = 4.5;
const LABEL_GAP = 17;
const HALO = { strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const;

interface Frame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  x: ScaleLinear<number, number>;
  y: ScaleLinear<number, number>;
}

function buildFrame(props: LineChartProps, width: number, height: number): Frame {
  const left = MARGIN.left;
  const right = width - MARGIN.right;
  const top = MARGIN.top;
  const bottom = height - MARGIN.bottom;
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    x: scaleLinear().domain([...props.xDomain]).range([left, right]),
    y: scaleLinear().domain([...props.yDomain]).range([bottom, top]),
  };
}

function Axes({ props, frame }: { props: LineChartProps; frame: Frame }) {
  const yTicks = ticksFor(props.yDomain, 5);
  const xTicks = ticksFor(props.xDomain, 5);
  return (
    <g fontSize={12}>
      {yTicks.map((tick) => (
        <g key={`y${tick}`}>
          <line
            x1={frame.left}
            x2={frame.right}
            y1={frame.y(tick)}
            y2={frame.y(tick)}
            className={tick === 0 ? "stroke-rule-strong" : "stroke-rule"}
          />
          <text x={frame.left - 8} y={frame.y(tick)} dy="0.32em" textAnchor="end" className="num fill-ink-3">
            {props.formatY(tick)}
          </text>
        </g>
      ))}
      <line x1={frame.left} x2={frame.right} y1={frame.bottom} y2={frame.bottom} className="stroke-rule-strong" />
      {xTicks.map((tick) => (
        <g key={`x${tick}`}>
          <line x1={frame.x(tick)} x2={frame.x(tick)} y1={frame.bottom} y2={frame.bottom + 5} className="stroke-rule-strong" />
          <text x={frame.x(tick)} y={frame.bottom + 20} textAnchor="middle" className="num fill-ink-3">
            {props.formatX(tick)}
          </text>
        </g>
      ))}
      <text x={frame.left - 8} y={14} className="fill-ink-2">
        {props.yTitle}
      </text>
      <text x={(frame.left + frame.right) / 2} y={frame.height - 6} textAnchor="middle" className="fill-ink-2">
        {props.xTitle}
      </text>
    </g>
  );
}

function References({ props, frame }: { props: LineChartProps; frame: Frame }) {
  const low = Math.max(props.xDomain[0], props.yDomain[0]);
  const high = Math.min(props.xDomain[1], props.yDomain[1]);
  const along = low + (high - low) * 0.62;
  return (
    <g fontSize={12}>
      {props.hLines?.map((line) => (
        <g key={line.label}>
          <line
            x1={frame.left}
            x2={frame.right}
            y1={frame.y(line.value)}
            y2={frame.y(line.value)}
            strokeDasharray="2 4"
            className="stroke-ink-3"
          />
          <text x={frame.right - 4} y={frame.y(line.value) - 7} textAnchor="end" className="fill-ink-2 stroke-paper" {...HALO}>
            {line.label}
          </text>
        </g>
      ))}
      {props.diagonal ? (
        <g>
          <line
            x1={frame.x(low)}
            y1={frame.y(low)}
            x2={frame.x(high)}
            y2={frame.y(high)}
            strokeDasharray="6 4"
            className="stroke-ink-3"
          />
          <text x={frame.x(along) + 8} y={frame.y(along) + 18} className="fill-ink-2 stroke-paper" {...HALO}>
            {props.diagonal.label}
          </text>
        </g>
      ) : null}
    </g>
  );
}

function Callout({ callout, frame }: { callout: NonNullable<LineChartProps["callout"]>; frame: Frame }) {
  const cx = frame.x(callout.x);
  const cy = frame.y(callout.y);
  const flip = cx > (frame.left + frame.right) / 2;
  const below = cy - 14 < frame.top + 8;
  return (
    <g fontSize={13}>
      <circle cx={cx} cy={cy} r={6} className="fill-ink stroke-paper" strokeWidth={2} />
      <text
        x={flip ? cx - 10 : cx + 10}
        y={below ? cy + 24 : cy - 12}
        textAnchor={flip ? "end" : "start"}
        className="fill-ink stroke-paper font-medium"
        {...HALO}
      >
        {callout.label}
      </text>
    </g>
  );
}

function sizeRadius(series: readonly LineSeries[]): (size: number | undefined) => number {
  const sizes = series.flatMap((item) => item.points.flatMap((point) => (point.size === undefined ? [] : [point.size])));
  if (sizes.length === 0) return () => MARKER_RADIUS;
  const scale = scaleSqrt().domain([0, Math.max(...sizes)]).range([3, 11]);
  return (size) => (size === undefined ? MARKER_RADIUS : scale(size));
}

function markerAnchors(item: LineSeries, radiusOf: (size: number | undefined) => number) {
  if (item.markers === "points") {
    return item.points.map((point) => ({ x: point.x, y: point.y, r: radiusOf(point.size) }));
  }
  return item.markers.flatMap((at) => {
    const y = interpolateAt(item.points, at);
    return y === null ? [] : [{ x: at, y, r: MARKER_RADIUS }];
  });
}

function SeriesLayer({ series, frame }: { series: readonly LineSeries[]; frame: Frame }) {
  const radiusOf = sizeRadius(series);
  return (
    <g>
      {series.map((item) => {
        const sorted = [...item.points].sort((a, b) => a.x - b.x);
        return (
          <g key={item.id} className={STROKE[item.tone]}>
            <path
              d={linePath(sorted, frame.x, frame.y)}
              fill="none"
              strokeWidth={item.weight ?? 2}
              strokeDasharray={item.dash}
              strokeLinejoin="round"
            />
            {markerAnchors(item, radiusOf).map((anchor) => (
              <path
                key={`${anchor.x}-${anchor.y}`}
                d={markerPath(item.marker, frame.x(anchor.x), frame.y(anchor.y), anchor.r)}
                className="fill-paper"
                strokeWidth={1.75}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

function EndLabels({ series, frame }: { series: readonly LineSeries[]; frame: Frame }) {
  const ends = series.flatMap((item) => {
    if (item.points.length === 0) return [];
    const last = item.points.reduce((a, b) => (b.x > a.x ? b : a));
    return [{ item, endX: frame.x(last.x), endY: frame.y(last.y) }];
  });
  const placed = spreadLabels(
    ends.map(({ item, endY }) => ({ id: item.id, target: endY })),
    LABEL_GAP,
    frame.top + 4,
    frame.bottom - 4,
  );
  return (
    <g fontSize={13}>
      {ends.map(({ item, endX, endY }, index) => (
        <g key={item.id}>
          <path
            d={`M${endX} ${endY}L${frame.right + 10} ${placed[index].y}`}
            fill="none"
            strokeWidth={1}
            className="stroke-rule-strong"
          />
          <text x={frame.right + 14} y={placed[index].y} dy="0.32em" className="fill-ink font-medium">
            {item.label}
          </text>
        </g>
      ))}
    </g>
  );
}

export function LineChart(props: LineChartProps) {
  const width = props.width ?? 560;
  const height = props.height ?? 340;
  const frame = buildFrame(props, width, height);
  return (
    <div
      className="overflow-x-auto"
      role="region"
      tabIndex={0}
      aria-label={`${props.name}. Scrolls sideways on narrow screens.`}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-labelledby={`${props.id}-name ${props.id}-desc`}
        className="block h-auto w-full"
        style={{ minWidth: width, maxWidth: width * 1.3 }}
      >
        <title id={`${props.id}-name`}>{props.name}</title>
        <desc id={`${props.id}-desc`}>{props.description}</desc>
        <Axes props={props} frame={frame} />
        <References props={props} frame={frame} />
        <SeriesLayer series={props.series} frame={frame} />
        {props.callout ? <Callout callout={props.callout} frame={frame} /> : null}
        <EndLabels series={props.series} frame={frame} />
      </svg>
    </div>
  );
}
