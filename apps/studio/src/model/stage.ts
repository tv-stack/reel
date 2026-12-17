// Pure stage geometry: smart snapping guides while dragging or resizing, aspect-ratio corner
// resizing, single/multi-layer alignment, and action/title safe area rectangles. All inputs and
// outputs are in composition pixels; nothing here draws or touches the DOM.

export interface StageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StageSize {
  width: number;
  height: number;
}

/** One alignment guide drawn on the stage overlay while dragging or resizing. */
export interface GuideLine {
  /** `"x"` is a vertical line at `x = at`; `"y"` is a horizontal line at `y = at`. */
  axis: "x" | "y";
  at: number;
  /** Span along the perpendicular axis, in composition pixels. */
  from: number;
  to: number;
}

export type ResizeHandle = "nw" | "ne" | "sw" | "se";
export type AlignOp = "left" | "centerH" | "right" | "top" | "middleV" | "bottom";

/** Standard broadcast/video safe area insets: 5% per side (90% action-safe), 10% per side (80% title-safe). */
export const SAFE_ACTION_INSET = 0.05;
export const SAFE_TITLE_INSET = 0.1;

/** Action-safe (90%) and title-safe (80%) rectangles in composition pixels. */
export function safeAreaRects(stage: StageSize): { action: StageRect; title: StageRect } {
  const ax = stage.width * SAFE_ACTION_INSET;
  const ay = stage.height * SAFE_ACTION_INSET;
  const tx = stage.width * SAFE_TITLE_INSET;
  const ty = stage.height * SAFE_TITLE_INSET;
  return {
    action: { x: ax, y: ay, w: stage.width - 2 * ax, h: stage.height - 2 * ay },
    title: { x: tx, y: ty, w: stage.width - 2 * tx, h: stage.height - 2 * ty },
  };
}

/** Combined bounding box of one or more rectangles, or null when empty. */
export function unionRects(rects: readonly StageRect[]): StageRect | null {
  if (!rects.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  return { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
}

interface AxisTarget {
  at: number;
  kind: "edge" | "center";
  from: number;
  to: number;
}

function collectTargets(siblings: readonly StageRect[], stage: StageSize): { x: AxisTarget[]; y: AxisTarget[] } {
  const x: AxisTarget[] = [
    { at: 0, kind: "edge", from: 0, to: stage.height },
    { at: stage.width / 2, kind: "center", from: 0, to: stage.height },
    { at: stage.width, kind: "edge", from: 0, to: stage.height },
  ];
  const y: AxisTarget[] = [
    { at: 0, kind: "edge", from: 0, to: stage.width },
    { at: stage.height / 2, kind: "center", from: 0, to: stage.width },
    { at: stage.height, kind: "edge", from: 0, to: stage.width },
  ];
  for (const r of siblings) {
    if (r.w <= 0 || r.h <= 0) continue;
    x.push(
      { at: r.x, kind: "edge", from: r.y, to: r.y + r.h },
      { at: r.x + r.w / 2, kind: "center", from: r.y, to: r.y + r.h },
      { at: r.x + r.w, kind: "edge", from: r.y, to: r.y + r.h },
    );
    y.push(
      { at: r.y, kind: "edge", from: r.x, to: r.x + r.w },
      { at: r.y + r.h / 2, kind: "center", from: r.x, to: r.x + r.w },
      { at: r.y + r.h, kind: "edge", from: r.x, to: r.x + r.w },
    );
  }
  return { x, y };
}

function bestAxisSnap(
  sources: readonly { pos: number; kind: "edge" | "center" }[],
  targets: readonly AxisTarget[],
  threshold: number,
  axis: "x" | "y",
  boxFrom: number,
  boxTo: number,
): { delta: number; guides: GuideLine[] } {
  if (threshold <= 0) return { delta: 0, guides: [] };
  let bestDist = threshold + 1e-6;
  let bestDelta = 0;
  let matched = false;
  for (const s of sources) {
    for (const t of targets) {
      if (s.kind !== t.kind) continue;
      const diff = t.at - s.pos;
      const dist = Math.abs(diff);
      if (dist < bestDist) {
        bestDist = dist;
        bestDelta = diff;
        matched = true;
      }
    }
  }
  if (!matched) return { delta: 0, guides: [] };
  // Collect all aligned guides at the snapped position (deduped by `at`).
  const byAt = new Map<number, GuideLine>();
  for (const s of sources) {
    const snappedPos = s.pos + bestDelta;
    for (const t of targets) {
      if (s.kind !== t.kind) continue;
      if (Math.abs(t.at - snappedPos) > 0.5) continue;
      const from = Math.min(boxFrom, t.from);
      const to = Math.max(boxTo, t.to);
      const key = Math.round(t.at * 2) / 2;
      const prev = byAt.get(key);
      if (prev) {
        prev.from = Math.min(prev.from, from);
        prev.to = Math.max(prev.to, to);
      } else {
        byAt.set(key, { axis, at: t.at, from, to });
      }
    }
  }
  return { delta: bestDelta, guides: [...byAt.values()] };
}

/**
 * Snaps a dragged rectangle `box` (at its proposed unsnapped position) to stage edges/center and
 * sibling edges/centers within `threshold` composition pixels. Returns the snap adjustment
 * `(dx, dy)` and the active guide lines to draw on the stage overlay.
 */
export function snapMove(
  box: StageRect,
  siblings: readonly StageRect[],
  stage: StageSize,
  threshold: number,
  enabled = true,
  axes: { x?: boolean; y?: boolean } = {},
): { dx: number; dy: number; guides: GuideLine[] } {
  if (!enabled || threshold <= 0) return { dx: 0, dy: 0, guides: [] };
  const allowX = axes.x !== false;
  const allowY = axes.y !== false;
  const targets = collectTargets(siblings, stage);
  const sx = allowX
    ? bestAxisSnap(
        [
          { pos: box.x, kind: "edge" },
          { pos: box.x + box.w / 2, kind: "center" },
          { pos: box.x + box.w, kind: "edge" },
        ],
        targets.x,
        threshold,
        "x",
        box.y,
        box.y + box.h,
      )
    : { delta: 0, guides: [] };
  const sy = allowY
    ? bestAxisSnap(
        [
          { pos: box.y, kind: "edge" },
          { pos: box.y + box.h / 2, kind: "center" },
          { pos: box.y + box.h, kind: "edge" },
        ],
        targets.y,
        threshold,
        "y",
        box.x + sx.delta,
        box.x + sx.delta + box.w,
      )
    : { delta: 0, guides: [] };
  // Re-evaluate X guides using the snapped Y bounds so vertical guide ends match the snapped box cleanly.
  const finalX =
    allowX && sy.delta !== 0
      ? bestAxisSnap(
          [
            { pos: box.x, kind: "edge" },
            { pos: box.x + box.w / 2, kind: "center" },
            { pos: box.x + box.w, kind: "edge" },
          ],
          targets.x,
          threshold,
          "x",
          box.y + sy.delta,
          box.y + sy.delta + box.h,
        )
      : sx;
  return { dx: finalX.delta, dy: sy.delta, guides: [...finalX.guides, ...sy.guides] };
}

/**
 * Resizes `start` by dragging corner `handle` by `(dx, dy)` composition pixels. When
 * `preserveAspect` is true (Shift held), preserves `start.w / start.h` while keeping the opposite
 * corner anchored. Optionally snaps the dragged edges to stage and sibling edges.
 */
export function resizeRect(
  start: StageRect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  opts: {
    preserveAspect?: boolean;
    minSize?: number;
    siblings?: readonly StageRect[];
    stage?: StageSize;
    snapThreshold?: number;
  } = {},
): { rect: StageRect; guides: GuideLine[] } {
  const min = Math.max(1, opts.minSize ?? 4);
  const leftMove = handle === "nw" || handle === "sw";
  const topMove = handle === "nw" || handle === "ne";

  let x1 = leftMove ? start.x + dx : start.x;
  let x2 = leftMove ? start.x + start.w : start.x + start.w + dx;
  let y1 = topMove ? start.y + dy : start.y;
  let y2 = topMove ? start.y + start.h : start.y + start.h + dy;

  // Enforce minimum dimensions while anchoring the opposite corner.
  if (x2 - x1 < min) {
    if (leftMove) x1 = x2 - min;
    else x2 = x1 + min;
  }
  if (y2 - y1 < min) {
    if (topMove) y1 = y2 - min;
    else y2 = y1 + min;
  }

  const guides: GuideLine[] = [];
  if (opts.stage && opts.snapThreshold && opts.snapThreshold > 0 && !opts.preserveAspect) {
    const targets = collectTargets(opts.siblings ?? [], opts.stage);
    const edgeX = leftMove ? x1 : x2;
    const snapX = bestAxisSnap([{ pos: edgeX, kind: "edge" }], targets.x, opts.snapThreshold, "x", y1, y2);
    if (snapX.guides.length) {
      if (leftMove && x2 - (x1 + snapX.delta) >= min) {
        x1 += snapX.delta;
        guides.push(...snapX.guides);
      } else if (!leftMove && x2 + snapX.delta - x1 >= min) {
        x2 += snapX.delta;
        guides.push(...snapX.guides);
      }
    }
    const edgeY = topMove ? y1 : y2;
    const snapY = bestAxisSnap([{ pos: edgeY, kind: "edge" }], targets.y, opts.snapThreshold, "y", x1, x2);
    if (snapY.guides.length) {
      if (topMove && y2 - (y1 + snapY.delta) >= min) {
        y1 += snapY.delta;
        guides.push(...snapY.guides);
      } else if (!topMove && y2 + snapY.delta - y1 >= min) {
        y2 += snapY.delta;
        guides.push(...snapY.guides);
      }
    }
  }

  if (opts.preserveAspect && start.w > 0 && start.h > 0) {
    const aspect = start.w / start.h;
    const rawW = x2 - x1;
    const rawH = y2 - y1;
    const scaleW = rawW / start.w;
    const scaleH = rawH / start.h;
    // Follow whichever axis changed more relative to the original size.
    const useW = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1);
    let w = useW ? rawW : rawH * aspect;
    let h = useW ? rawW / aspect : rawH;
    if (w < min) {
      w = min;
      h = w / aspect;
    }
    if (h < min) {
      h = min;
      w = h * aspect;
    }
    if (leftMove) x1 = x2 - w;
    else x2 = x1 + w;
    if (topMove) y1 = y2 - h;
    else y2 = y1 + h;

    // Optional snapping for aspect-locked drag on the dominant axis.
    if (opts.stage && opts.snapThreshold && opts.snapThreshold > 0) {
      const targets = collectTargets(opts.siblings ?? [], opts.stage);
      if (useW) {
        const edgeX = leftMove ? x1 : x2;
        const snapX = bestAxisSnap([{ pos: edgeX, kind: "edge" }], targets.x, opts.snapThreshold, "x", y1, y2);
        if (snapX.guides.length) {
          const nextW = leftMove ? x2 - (x1 + snapX.delta) : x2 + snapX.delta - x1;
          const nextH = nextW / aspect;
          if (nextW >= min && nextH >= min) {
            if (leftMove) x1 = x2 - nextW;
            else x2 = x1 + nextW;
            if (topMove) y1 = y2 - nextH;
            else y2 = y1 + nextH;
            guides.push(...snapX.guides);
          }
        }
      } else {
        const edgeY = topMove ? y1 : y2;
        const snapY = bestAxisSnap([{ pos: edgeY, kind: "edge" }], targets.y, opts.snapThreshold, "y", x1, x2);
        if (snapY.guides.length) {
          const nextH = topMove ? y2 - (y1 + snapY.delta) : y2 + snapY.delta - y1;
          const nextW = nextH * aspect;
          if (nextW >= min && nextH >= min) {
            if (leftMove) x1 = x2 - nextW;
            else x2 = x1 + nextW;
            if (topMove) y1 = y2 - nextH;
            else y2 = y1 + nextH;
            guides.push(...snapY.guides);
          }
        }
      }
    }
  }

  return {
    rect: {
      x: Math.round(x1),
      y: Math.round(y1),
      w: Math.max(min, Math.round(x2 - x1)),
      h: Math.max(min, Math.round(y2 - y1)),
    },
    guides,
  };
}

/**
 * Computes composition-pixel deltas `(dx, dy)` to align `rects`.
 * - Single item: aligns against the stage bounds (`0..stage.width`, `0..stage.height`).
 * - Multiple items: aligns each item against their combined selection bounding box.
 */
export function alignRects(rects: readonly StageRect[], stage: StageSize, op: AlignOp): { dx: number; dy: number }[] {
  if (!rects.length) return [];
  const bounds = rects.length === 1 ? { x: 0, y: 0, w: stage.width, h: stage.height } : unionRects(rects)!;
  return rects.map((r) => {
    switch (op) {
      case "left":
        return { dx: bounds.x - r.x, dy: 0 };
      case "centerH":
        return { dx: bounds.x + (bounds.w - r.w) / 2 - r.x, dy: 0 };
      case "right":
        return { dx: bounds.x + bounds.w - (r.x + r.w), dy: 0 };
      case "top":
        return { dx: 0, dy: bounds.y - r.y };
      case "middleV":
        return { dx: 0, dy: bounds.y + (bounds.h - r.h) / 2 - r.y };
      case "bottom":
        return { dx: 0, dy: bounds.y + bounds.h - (r.y + r.h) };
    }
  });
}
