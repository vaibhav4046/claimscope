"use client";

import Link from "next/link";
import { useState, type KeyboardEvent } from "react";
import { HaloText, LinkLine, NodeMark } from "./GraphParts";
import { describeNode, neighbourhood, nodeAriaLabel } from "./ring-describe";
import type { PlacedNode, RingLayout } from "./ring-layout";

interface RingGraphProps {
  layout: RingLayout;
  weakLinksOnly: boolean;
  /** Claims that have a case file. A claim mark outside this set opens nothing. */
  openable: ReadonlySet<string>;
}

interface NodeHandlers {
  onEnter: () => void;
  onLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** Lines fade when another node is active, and start lighter in a dense ring so crossings stay readable. */
function linkOpacity(dense: boolean, incident: boolean | undefined): string {
  if (incident === undefined) return dense ? "opacity-40" : "";
  return incident ? "" : "opacity-15";
}

/** Transparent target around a mark so small shapes are easy to hover and press. */
function HitArea({ node }: { node: PlacedNode }) {
  return <circle cx={node.x} cy={node.y} r={node.r * 1.4 + 8} className="fill-transparent" />;
}

function ClaimNode({ node, handlers, ring, opens }: { node: PlacedNode; handlers: NodeHandlers; ring: boolean; opens: boolean }) {
  const label = nodeAriaLabel(node.kind, node.label, node.degree);
  const events = {
    onPointerEnter: handlers.onEnter,
    onPointerLeave: handlers.onLeave,
    onFocus: handlers.onFocus,
    onBlur: handlers.onBlur,
  };
  const mark = (
    <>
      <HitArea node={node} />
      {ring ? <circle cx={node.x} cy={node.y} r={node.r + 5} className="fill-none stroke-focus" strokeWidth={2} /> : null}
      <NodeMark kind={node.kind} x={node.x} y={node.y} r={node.r} />
    </>
  );
  if (!opens) {
    return (
      <g role="img" tabIndex={0} aria-label={`${label}. No case file.`} {...events}>
        {mark}
      </g>
    );
  }
  return (
    <Link href={`/case/${node.claimId}`} aria-label={`${label}. Opens the case file.`} {...events}>
      {mark}
    </Link>
  );
}

interface SharedNodeProps {
  node: PlacedNode;
  handlers: NodeHandlers;
  ring: boolean;
  pressed: boolean;
  onToggle: () => void;
}

/** A shared item has no page of its own, so pressing it pins its highlight instead. */
function SharedNode({ node, handlers, ring, pressed, onToggle }: SharedNodeProps) {
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onToggle();
  };
  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={pressed}
      aria-label={`${nodeAriaLabel(node.kind, node.label, node.degree)}. Press to keep its links highlighted.`}
      onClick={onToggle}
      onKeyDown={onKeyDown}
      onPointerEnter={handlers.onEnter}
      onPointerLeave={handlers.onLeave}
      onFocus={handlers.onFocus}
      onBlur={handlers.onBlur}
    >
      <HitArea node={node} />
      {ring ? <circle cx={node.x} cy={node.y} r={node.r * 1.4 + 5} className="fill-none stroke-focus" strokeWidth={2} /> : null}
      <NodeMark kind={node.kind} x={node.x} y={node.y} r={node.r} />
    </g>
  );
}

interface ReadoutProps {
  layout: RingLayout;
  activeId: string | null;
  pinnedId: string | null;
  onClear: () => void;
}

function Readout({ layout, activeId, pinnedId, onClear }: ReadoutProps) {
  const readout = activeId ? describeNode(layout, activeId) : null;
  return (
    <div className="mt-3 min-h-[5.5rem] border-t border-rule pt-3 text-sm">
      {readout ? (
        <>
          <p className="font-medium text-ink">
            {readout.title}
            {pinnedId === activeId ? <span className="tag ml-2 align-middle">Highlight kept</span> : null}
          </p>
          <p className="mt-0.5 max-w-[70ch] text-ink-2">{readout.detail}</p>
        </>
      ) : (
        <p className="max-w-[70ch] text-ink-3">
          Hover, focus or press a shared item to see which claims it joins. A claim mark opens its case file if it has one.
        </p>
      )}
      {pinnedId ? (
        <button type="button" className="btn btn-quiet mt-2" onClick={onClear}>
          Clear highlight
        </button>
      ) : null}
    </div>
  );
}

/**
 * The interactive drawing. Positions come in precomputed from the server, so this component only
 * decides what is bright. Hovering or focusing a node brightens it, its neighbours and the links
 * between them, and shows the edge labels that were hidden to avoid overlap.
 */
export function RingGraph({ layout, weakLinksOnly, openable }: RingGraphProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const activeId = hovered ?? focused ?? pinned;
  const near = activeId ? neighbourhood(layout, activeId) : null;
  const handlersFor = (id: string): NodeHandlers => ({
    onEnter: () => setHovered(id),
    onLeave: () => setHovered((current) => (current === id ? null : current)),
    onFocus: () => setFocused(id),
    onBlur: () => setFocused((current) => (current === id ? null : current)),
  });
  const frame = weakLinksOnly ? "border border-dashed border-ink-3" : "border border-rule";

  return (
    <div>
      <div role="region" aria-label={`Graph of ${layout.ringId}, scrolls sideways on narrow screens`} className={`overflow-x-auto bg-raised ${frame}`}>
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="group"
          aria-label={`Link graph of ${layout.ringId}: ${layout.nodes.length} nodes, ${layout.links.length} links`}
          className="block h-auto w-full min-w-[640px]"
        >
          <g>
            {layout.links.map((link) => (
              <LinkLine
                key={link.id}
                strength={link.strength}
                x1={link.x1}
                y1={link.y1}
                x2={link.x2}
                y2={link.y2}
                className={linkOpacity(layout.dense, near?.linkIds.has(link.id))}
              />
            ))}
          </g>
          <g>
            {layout.nodes.map((node) => {
              const dim = near && !near.nodeIds.has(node.id) ? "opacity-30" : "";
              const ring = hovered === node.id || pinned === node.id;
              return (
                <g key={node.id} className={dim}>
                  {node.claimId ? (
                    <ClaimNode node={node} handlers={handlersFor(node.id)} ring={ring} opens={openable.has(node.claimId)} />
                  ) : (
                    <SharedNode
                      node={node}
                      handlers={handlersFor(node.id)}
                      ring={ring}
                      pressed={pinned === node.id}
                      onToggle={() => setPinned((current) => (current === node.id ? null : node.id))}
                    />
                  )}
                </g>
              );
            })}
          </g>
          <g aria-hidden="true" pointerEvents="none">
            {layout.links
              .filter((link) => link.labelVisible || near?.linkIds.has(link.id))
              .map((link) => (
                <HaloText
                  key={link.id}
                  x={link.mx}
                  y={link.my}
                  anchor="middle"
                  className={near && !near.linkIds.has(link.id) ? "fill-ink-3 opacity-30" : "fill-ink-3"}
                >
                  {link.kind}
                </HaloText>
              ))}
            {layout.nodes
              .filter((node) => node.labelVisible || near?.nodeIds.has(node.id))
              .map((node) => (
                <HaloText
                  key={node.id}
                  x={node.labelSide === "right" ? node.x + node.r * 1.4 + 4 : node.x - node.r * 1.4 - 4}
                  y={node.y}
                  anchor={node.labelSide === "right" ? "start" : "end"}
                  mono
                  className={near && !near.nodeIds.has(node.id) ? "fill-ink opacity-30" : "fill-ink"}
                >
                  {node.text}
                </HaloText>
              ))}
          </g>
        </svg>
      </div>
      <Readout layout={layout} activeId={activeId} pinnedId={pinned} onClear={() => setPinned(null)} />
    </div>
  );
}
