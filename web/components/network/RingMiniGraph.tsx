import Link from "next/link";
import type { Ring } from "@/lib/contracts/rings";
import { HaloText, LinkLine, NodeMark } from "./GraphParts";
import { textWidth } from "./label-placement";
import { miniSummary } from "./ring-describe";
import { LABEL_FONT_SIZE, layoutRing } from "./ring-layout";

interface RingMiniGraphProps {
  ring: Ring;
  /** The claim whose case file is open. Its node gets a heavier outline and a text label. */
  highlightClaimId?: string;
  /** Height of the drawing in pixels. The width follows at 1.8 times the height. */
  height?: number;
}

const THIS_CLAIM = "This claim";
const ASPECT = 1.8;

/**
 * A small, read-only picture of one ring for the case file. The layout is a pure function of the
 * ring, so this is a server component with no client code: the drawing is labelled as one image
 * and the sentence under it carries the same facts in words. The full explorer is one link away.
 */
export function RingMiniGraph({ ring, highlightClaimId, height = 220 }: RingMiniGraphProps) {
  const width = Math.round(height * ASPECT);
  const layout = layoutRing(ring, width, height);
  const current = layout.nodes.find((node) => node.claimId !== null && node.claimId === highlightClaimId);
  const summary = miniSummary(ring);
  const frame = ring.weakLinksOnly ? "border border-dashed border-ink-3" : "border border-rule";
  const labelWidth = textWidth(THIS_CLAIM, LABEL_FONT_SIZE);
  const labelOnRight = current ? current.x + current.r + 10 + labelWidth <= width : true;

  return (
    <figure className="min-w-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Link graph of ${ring.id}, ${layout.nodes.length} nodes. ${summary}${current ? " The heavier outline is this claim." : ""}`}
        className={`block h-auto w-full bg-raised ${frame}`}
        style={{ maxHeight: height }}
        preserveAspectRatio="xMidYMid meet"
      >
        {layout.links.map((link) => (
          <LinkLine
            key={link.id}
            strength={link.strength}
            x1={link.x1}
            y1={link.y1}
            x2={link.x2}
            y2={link.y2}
            className={layout.dense ? "opacity-40" : ""}
          />
        ))}
        {layout.nodes.map((node) => (
          <NodeMark key={node.id} kind={node.kind} x={node.x} y={node.y} r={node.r} current={node === current} />
        ))}
        {current ? (
          <HaloText
            x={labelOnRight ? current.x + current.r + 10 : current.x - current.r - 10}
            y={current.y}
            anchor={labelOnRight ? "start" : "end"}
            className="fill-ink font-semibold"
          >
            {THIS_CLAIM}
          </HaloText>
        ) : null}
      </svg>
      <figcaption className="mt-2 max-w-[60ch] text-sm text-ink-2">
        {summary}
        {layout.hiddenNodes > 0 ? ` The drawing shows the ${layout.nodes.length} best-connected of ${layout.totalNodes} nodes.` : ""}
      </figcaption>
      <p className="mt-1 text-xs text-ink-3">Discs are claims. Other shapes are shared items such as a phone or a bank account.</p>
      <p className="mt-2">
        <Link href={`/network?ring=${ring.id}`} className="inline-flex min-h-9 items-center text-sm font-medium">
          Open {ring.id} in the Network sheet
        </Link>
      </p>
    </figure>
  );
}
