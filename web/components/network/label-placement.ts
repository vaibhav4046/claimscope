/**
 * Greedy label placement for the graph. Labels are offered in priority order and kept only when
 * they sit inside the canvas and clear every label already kept and every node mark. A label that
 * loses stays hidden until its node is hovered or focused, which is how dense rings stay legible.
 */
export interface Box {
  /** Top-left corner. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelCandidate {
  id: string;
  box: Box;
  /** Obstacle ids this label may touch, such as the two ends of the edge it sits on. */
  touches: readonly string[];
}

export interface Obstacle {
  id: string;
  box: Box;
}

/** Mono and sans glyphs both fit inside 0.62em, so this over-estimates a little and never under-estimates. */
const GLYPH_EM = 0.62;

export function textWidth(text: string, fontSize: number): number {
  return Math.ceil(text.length * fontSize * GLYPH_EM);
}

export function boxesOverlap(a: Box, b: Box, gap = 1): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

function inside(box: Box, bounds: Box): boolean {
  return (
    box.x >= bounds.x &&
    box.y >= bounds.y &&
    box.x + box.w <= bounds.x + bounds.w &&
    box.y + box.h <= bounds.y + bounds.h
  );
}

/** Ids of the labels that may be drawn without overlap, decided in the order given. */
export function chooseVisible(
  candidates: readonly LabelCandidate[],
  obstacles: readonly Obstacle[],
  bounds: Box,
): Set<string> {
  const kept: Box[] = [];
  const visible = new Set<string>();
  for (const candidate of candidates) {
    if (!inside(candidate.box, bounds)) continue;
    const hitsKept = kept.some((box) => boxesOverlap(candidate.box, box));
    const hitsMark = obstacles.some(
      (obstacle) => !candidate.touches.includes(obstacle.id) && boxesOverlap(candidate.box, obstacle.box, 0),
    );
    if (hitsKept || hitsMark) continue;
    kept.push(candidate.box);
    visible.add(candidate.id);
  }
  return visible;
}
