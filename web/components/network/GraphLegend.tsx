import { LinkLine, NodeMark } from "./GraphParts";
import { SHAPE_NAME, SHAPE_OF_KIND } from "./mark-geometry";
import { KIND_NAME, sortKinds, STRENGTH_COPY, STRENGTH_ORDER } from "./ring-kinds";
import type { RingLayout } from "./ring-layout";

/**
 * Key for the graph. It lists only the kinds and link strengths that the ring actually draws, so
 * the legend never explains a mark the reader cannot find.
 */
export function GraphLegend({ layout }: { layout: RingLayout }) {
  const kinds = sortKinds(new Set(layout.nodes.map((node) => node.kind)));
  const claim = kinds.filter((kind) => kind === "claim");
  const shared = kinds.filter((kind) => kind !== "claim");
  const strengths = STRENGTH_ORDER.filter((strength) => layout.links.some((link) => link.strength === strength));
  return (
    <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
      <section aria-labelledby="legend-shapes">
        <h3 id="legend-shapes" className="label">
          Shapes: what a mark is
        </h3>
        <ul className="mt-2 grid grid-cols-1 gap-y-1.5 text-sm min-[420px]:grid-cols-2 min-[420px]:gap-x-4">
          {[...claim, ...shared].map((kind) => (
            <li key={kind} className="flex items-center gap-2">
              <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="shrink-0">
                <NodeMark kind={kind} x={12} y={12} r={6.5} />
              </svg>
              <span className="text-ink">
                {KIND_NAME[kind]}
                <span className="block text-xs text-ink-3">{SHAPE_NAME[SHAPE_OF_KIND[kind]]}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="legend-lines">
        <h3 id="legend-lines" className="label">
          Lines: how strong a link is
        </h3>
        <ul className="mt-2 space-y-2 text-sm">
          {strengths.map((strength) => (
            <li key={strength} className="flex items-start gap-3">
              <svg width="44" height="14" viewBox="0 0 44 14" aria-hidden="true" focusable="false" className="mt-1 shrink-0">
                <LinkLine strength={strength} x1={2} y1={7} x2={42} y2={7} />
              </svg>
              <span className="text-ink">
                {STRENGTH_COPY[strength].title}: {STRENGTH_COPY[strength].style.toLowerCase()}
                <span className="block text-xs text-ink-3">{STRENGTH_COPY[strength].covers}</span>
              </span>
            </li>
          ))}
        </ul>
        {strengths.includes("weak") ? (
          <p className="mt-3 max-w-[40ch] text-xs text-ink-3">
            Weak links are support only. They never make a ring on their own.
          </p>
        ) : null}
      </section>
    </div>
  );
}
