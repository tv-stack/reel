// @js-stack/reel/layout: place nodes by their measured sizes instead of by eye. Import it from
// "@js-stack/reel/layout". `stack` puts items in a column (a text block, centered on a poster
// with `centerOn`), `row` side by side with their middles in line, `centerIn` one item in the
// middle of a box (a label in a badge), `boxOf` gives an item's box. Texts are measured with the
// stage's own layout, so the boxes are the ones `reel check` sees. Every function takes nodes
// (plain TypeScript) or props objects (Solid and React: `useStage()` gives the stage) and sets
// their `x` and `y`. Nothing here draws: it only computes numbers before the first frame.
import type { Node } from "@tv-stack/renderer";
import type { Stage } from "./draw/stage.ts";

/** A box in its parent's space: left, top, width and height, in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The props an item is measured from when it is not a node yet (a JSX element's props, or the
 * object later passed to `stage.node`). `x` and `y` are written to it.
 */
export interface ItemProps {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string | null;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string | number;
  lineHeight?: number;
  maxLines?: number;
  wrap?: boolean;
}

/** What the functions place: a node of the stage, or the props of one. */
export type LayoutItem = Node | ItemProps;

/** Where a placed block went: its box, and each item's box (in the same order). */
export interface Placement extends Box {
  items: Box[];
}

/** How items line up across the block: their left (top) edges, middles or right (bottom) edges. */
export type CrossAlign = "start" | "center" | "end";

export interface StackOptions {
  /** Space between one item and the next, in pixels; a list gives each gap in turn (the last repeats). Default 0. */
  gap?: number | number[];
  /** The block's left edge. Default: centered on `centerOn`, else the first item's `x`. */
  x?: number;
  /** The block's top edge. Default: centered on `centerOn`, else the first item's `y`. */
  y?: number;
  /**
   * A box (or a node, or a placed props object) to center the block on. With `x` given only the block's height is
   * centered (`stack` beside a poster); with `y` given, only its width.
   */
  centerOn?: Box | LayoutItem;
  /** How items line up across the block. Default: `"start"` for `stack`, `"center"` for `row`. */
  align?: CrossAlign;
}

export interface CenterOptions {
  /** Center across (`"x"`), down (`"y"`) or both. Default `"both"`. */
  axis?: "x" | "y" | "both";
}

const isNode = (item: unknown): item is Node =>
  !!item && typeof (item as Node).screenRect === "function" && Array.isArray((item as Node).children);

/** The drawn part of an item relative to its `x`, `y`: `dx`, `dy` (a group's children can start past 0) and its size. */
function extent(stage: Stage, item: LayoutItem): { dx: number; dy: number; w: number; h: number } {
  if (isNode(item)) {
    if (item.text != null) {
      const f = stage.fit(item);
      return { dx: 0, dy: 0, w: item.w || Math.ceil(f.width), h: f.height };
    }
    if (item.w > 0 && item.h > 0) return { dx: 0, dy: 0, w: item.w, h: item.h };
    // A group without a size of its own: the union of its children's boxes.
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const c of item.children) {
      if (c.hidden) continue;
      const e = extent(stage, c);
      x0 = Math.min(x0, c.x + e.dx);
      y0 = Math.min(y0, c.y + e.dy);
      x1 = Math.max(x1, c.x + e.dx + e.w);
      y1 = Math.max(y1, c.y + e.dy + e.h);
    }
    if (x0 === Infinity) return { dx: 0, dy: 0, w: item.w, h: item.h };
    return { dx: Math.min(0, x0), dy: Math.min(0, y0), w: Math.max(item.w, x1) - Math.min(0, x0), h: Math.max(item.h, y1) - Math.min(0, y0) };
  }
  if (item.text != null) {
    const w = item.w ?? 0;
    const layout = stage.measure(item.text, {
      fontSize: item.fontSize,
      fontFamily: item.fontFamily,
      fontWeight: item.fontWeight,
      lineHeight: item.lineHeight,
      // As `stage.node` does: a text with a `w` stays on one line unless it wraps.
      maxLines: w ? (item.wrap ? (item.maxLines ?? 0) : 1) : 0,
      maxWidth: w,
    });
    return { dx: 0, dy: 0, w: w || Math.ceil(layout.width), h: layout.height };
  }
  return { dx: 0, dy: 0, w: item.w ?? 0, h: item.h ?? 0 };
}

/**
 * The box an item takes in its parent's space: a text's lines as laid out (one line, or wrapped
 * at its `w`), an image or box by its `w` and `h`, a group by its children. `scale` is left out
 * (a node scales around its center, so its middle stays where it is).
 */
export function boxOf(stage: Stage, item: LayoutItem | Box): Box {
  if (!isNode(item) && !("text" in item) && "w" in item && "h" in item && "x" in item && "y" in item) {
    const b = item as Box;
    return { x: b.x, y: b.y, w: b.w, h: b.h };
  }
  const it = item as LayoutItem;
  const e = extent(stage, it);
  return { x: (it.x ?? 0) + e.dx, y: (it.y ?? 0) + e.dy, w: e.w, h: e.h };
}

function move(stage: Stage, item: LayoutItem, x: number, y: number): Box {
  const e = extent(stage, item);
  item.x = x - e.dx;
  item.y = y - e.dy;
  return { x, y, w: e.w, h: e.h };
}

function place(stage: Stage, items: LayoutItem[], o: StackOptions, across: boolean): Placement {
  const sizes = items.map((i) => extent(stage, i));
  const gapAt = (k: number) => (Array.isArray(o.gap) ? (o.gap[Math.min(k, o.gap.length - 1)] ?? 0) : (o.gap ?? 0));
  const main = (s: { w: number; h: number }) => (across ? s.w : s.h);
  const cross = (s: { w: number; h: number }) => (across ? s.h : s.w);
  let length = 0;
  sizes.forEach((s, k) => (length += main(s) + (k ? gapAt(k - 1) : 0)));
  const thickness = Math.max(0, ...sizes.map(cross));
  const w = across ? length : thickness;
  const h = across ? thickness : length;
  const first = items[0] ? boxOf(stage, items[0]) : { x: 0, y: 0, w: 0, h: 0 };
  const on = o.centerOn ? boxOf(stage, o.centerOn) : null;
  const x = o.x ?? (on ? on.x + (on.w - w) / 2 : first.x);
  const y = o.y ?? (on ? on.y + (on.h - h) / 2 : first.y);
  const align = o.align ?? (across ? "center" : "start");
  const boxes: Box[] = [];
  let at = 0;
  items.forEach((item, k) => {
    const s = sizes[k]!;
    if (k) at += gapAt(k - 1);
    const free = thickness - cross(s);
    const off = align === "center" ? free / 2 : align === "end" ? free : 0;
    boxes.push(across ? move(stage, item, x + at, y + off) : move(stage, item, x + off, y + at));
    at += main(s);
  });
  return { x, y, w, h, items: boxes };
}

/**
 * Puts items one under the other as one block (a title, a tagline, a rating row), `gap` apart,
 * and sets each item's `x` and `y`. With `centerOn: poster` and an `x`, the block's middle is the
 * poster's middle. Returns the block's box and each item's.
 */
export function stack(stage: Stage, items: LayoutItem[], o: StackOptions = {}): Placement {
  return place(stage, items, o, false);
}

/**
 * Puts items side by side (a badge, a score, a label; or a poster and a text block), `gap` apart,
 * their middles on one line (`align`), and sets each item's `x` and `y`. Returns the row's box
 * and each item's.
 */
export function row(stage: Stage, items: LayoutItem[], o: StackOptions = {}): Placement {
  return place(stage, items, o, true);
}

/**
 * Puts an item in the middle of a box (a label in a badge, a title on the screen) and sets its
 * `x` and `y`. When `box` is the item's parent node, the item is centered inside it (its `x`
 * and `y` are in the parent's space); otherwise both are in the same space.
 */
export function centerIn(stage: Stage, item: LayoutItem, box: Box | LayoutItem, o: CenterOptions = {}): Box {
  const outer = isNode(box) && isNode(item) && item.parent === box ? { x: 0, y: 0, w: box.w, h: box.h } : boxOf(stage, box);
  const own = boxOf(stage, item);
  const axis = o.axis ?? "both";
  const x = axis === "y" ? own.x : outer.x + (outer.w - own.w) / 2;
  const y = axis === "x" ? own.y : outer.y + (outer.h - own.h) / 2;
  return move(stage, item, x, y);
}
