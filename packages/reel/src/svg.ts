// @js-stack/reel/svg: SVG on the reel stage. An SVG file or string is drawn as an image node,
// rasterized at the size the node is drawn at (again when it scales up), and simple vector
// shapes (a path, a circle, a line) are SVG made from their props. Rasterizing happens on a
// canvas kept on the CPU, so a frame gives the same pixels in every process. Import it from
// "@js-stack/reel/svg"; the core never imports it.
import type { Node } from "@tv-stack/renderer";
import type { Stage, StageNodeProps } from "./draw/stage.ts";

/** An SVG ready to draw at any size. */
export interface SvgImage {
  /** The SVG markup. */
  readonly markup: string;
  /** Its own size, from `width`/`height` or the `viewBox` (0 when it gives none). */
  readonly width: number;
  readonly height: number;
  /** The image URL of the SVG rasterized at `w` x `h` pixels, for a node's `src`. */
  src(w: number, h: number): string;
}

/** An SVG on an image node that is rasterized again when it is drawn bigger. */
export interface SvgNode extends SvgImage {
  readonly node: Node;
}

/** The stroke and fill of a shape. Colors are CSS colors. */
export interface ShapeStyle {
  /** Fill color. Default none. */
  fill?: string;
  /** Stroke color. Default none. */
  stroke?: string;
  /** Stroke width in pixels. Default 2 when there is a stroke. */
  strokeWidth?: number;
  lineCap?: "butt" | "round" | "square";
  lineJoin?: "miter" | "round" | "bevel";
  /** Share of the stroke drawn, 0 to 1, from its start (a line that draws itself). Default 1. */
  progress?: number;
}

/** Props of {@link path}: the node's box (the path's coordinates are inside it), look and style. */
export interface PathProps extends ShapeStyle, Omit<StageNodeProps, "src" | "text"> {
  /** The path, in the node's own pixels (0, 0 is its top left). */
  d: string;
}

/** A vector shape on an image node: change its fields in a pose and it is drawn again. */
export interface Shape {
  readonly node: Node;
  d: string;
  fill: string | undefined;
  stroke: string | undefined;
  strokeWidth: number;
  progress: number;
}

const PREFIX = "reel-svg:";
/** Largest side of a raster, in pixels. */
const MAX_SIDE = 4096;

interface Registry {
  ids: Map<string, number>;
  markups: string[];
}
const registries = new WeakMap<object, Registry>();

/** The registry of SVG markups of a stage, made (and its image source registered) on first use. */
function registry(stage: Stage): Registry {
  let r = registries.get(stage.renderer);
  if (r) return r;
  const made: Registry = { ids: new Map(), markups: [] };
  registries.set(stage.renderer, (r = made));
  stage.source(PREFIX, async (url) => {
    const m = /^reel-svg:(\d+)@(\d+)x(\d+)$/.exec(url);
    const markup = m ? made.markups[Number(m[1])] : undefined;
    if (!m || markup === undefined) throw new Error(`no SVG for ${url}`);
    return { source: await rasterize(markup, Number(m[2]), Number(m[3])) };
  });
  return r;
}

/** The image URL of `markup` at `w` x `h` on `stage`. */
function urlOf(stage: Stage, markup: string, w: number, h: number): string {
  const r = registry(stage);
  let id = r.ids.get(markup);
  if (id === undefined) {
    id = r.markups.length;
    r.markups.push(markup);
    r.ids.set(markup, id);
  }
  const size = rasterSize(w, h);
  return `${PREFIX}${id}@${size.w}x${size.h}`;
}

/**
 * The raster of a drawing `w` x `h` pixels big: whole pixels, at most {@link MAX_SIDE} on a side.
 * A side past the cap shrinks both by the same share, so the raster keeps the drawing's shape: an
 * SVG fits its `viewBox` into the raster keeping its aspect, and a raster of another shape would
 * squeeze the drawing toward its middle (a wide chart zoomed in had its line drawn off its dots).
 */
export function rasterSize(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h, 1));
  const side = (v: number) => Math.max(1, Math.min(MAX_SIDE, Math.ceil(v * k)));
  return { w: side(w), h: side(h) };
}

/** Loads an SVG: `source` is its markup (starting with `<`) or the URL of a file. */
export async function loadSvg(stage: Stage, source: string): Promise<SvgImage> {
  const at = new Error().stack;
  let markup = source.trim();
  if (!markup.startsWith("<")) {
    const src = source;
    markup = await stage.ready(
      fetch(src)
        .then(async (res) => {
          if (!res.ok) throw new Error(`could not load ${src} (${res.status})`);
          return res.text();
        })
        .catch((e: Error) => {
          stage.fail({ code: "asset-failed", kind: "svg", src, at, message: `svg ${JSON.stringify(src)} did not load: ${e.message}` });
          return `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>`;
        }),
    );
  }
  const size = svgSize(markup);
  return { markup, width: size.width, height: size.height, src: (w, h) => urlOf(stage, markup, w, h) };
}

/**
 * An SVG on an image node (default: its own size at 0, 0). It is rasterized at the size it is
 * drawn at, scale included (rounded up to steps of about 19 %, so a zoom rasterizes it a few
 * times, not on every frame), and never drawn bigger than its raster.
 */
export async function svg(stage: Stage, source: string, props: Omit<StageNodeProps, "src" | "text"> = {}, parent?: Node): Promise<SvgNode> {
  const image = await loadSvg(stage, source);
  const node = stage.node({ w: image.width || 100, h: image.height || 100, name: source.startsWith("<") ? "svg" : `svg ${source}`, ...props }, parent);
  follow(stage, node, () => image.markup);
  return Object.assign(image, { node });
}

/** A path drawn with a stroke and a fill; set its fields in a pose to animate it. */
export function path(stage: Stage, props: PathProps, parent?: Node): Shape {
  const { d, fill, stroke, strokeWidth, lineCap, lineJoin, progress, ...box } = props;
  const node = stage.node({ name: "path", ...box }, parent);
  stage.annotate(node, { shape: true });
  const shape: Shape = {
    node,
    d,
    fill,
    stroke,
    strokeWidth: strokeWidth ?? (stroke ? 2 : 0),
    progress: progress ?? 1,
  };
  follow(stage, node, () => {
    const w = node.w;
    const h = node.h;
    const sw = shape.stroke ? shape.strokeWidth : 0;
    const p = Math.max(0, Math.min(1, shape.progress));
    // `pathLength="1"` makes the dash pattern count in shares of the path: a dash `p` long, then
    // a gap, draws the first `p` of it.
    const dash = shape.stroke && p < 1 ? ` pathLength="1" stroke-dasharray="${round(p)} 2"` : "";
    const attrs = [
      `d="${escapeAttr(shape.d)}"`,
      `fill="${escapeAttr(shape.fill ?? "none")}"`,
      shape.stroke ? `stroke="${escapeAttr(shape.stroke)}" stroke-width="${round(sw)}"` : "",
      lineCap ? `stroke-linecap="${lineCap}"` : "",
      lineJoin ? `stroke-linejoin="${lineJoin}"` : "",
    ].join(" ");
    if (shape.stroke && p <= 0 && !shape.fill) return null;
    // `preserveAspectRatio="none"`: the shape fills its raster exactly, so a raster a part of a
    // pixel off the node's shape (sides are whole pixels) never moves the drawing inside it.
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${round(w)}" height="${round(h)}" viewBox="0 0 ${round(w)} ${round(h)}" preserveAspectRatio="none"><path ${attrs}${dash}/></svg>`;
  });
  return shape;
}

/** Props of {@link circle}: its center and radius, look and style. */
export interface CircleProps extends ShapeStyle, Omit<StageNodeProps, "src" | "text" | "x" | "y" | "w" | "h"> {
  cx: number;
  cy: number;
  r: number;
}

/** A circle (a stroke and a fill) centered on `cx`, `cy`; `progress` draws its outline from the top, clockwise. */
export function circle(stage: Stage, props: CircleProps, parent?: Node): Shape {
  const { cx, cy, r, ...rest } = props;
  const pad = Math.ceil((rest.stroke ? (rest.strokeWidth ?? 2) : 0) / 2) + 1;
  const size = 2 * (r + pad);
  return path(stage, { name: "circle", ...rest, x: cx - r - pad, y: cy - r - pad, w: size, h: size, d: arcPath(r + pad, r + pad, r, 0, 1) }, parent);
}

/** Props of {@link line}: its two ends, look and style. */
export interface LineProps extends ShapeStyle, Omit<StageNodeProps, "src" | "text" | "x" | "y" | "w" | "h"> {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A straight line from `x1`, `y1` to `x2`, `y2`; `progress` draws it from its start. */
export function line(stage: Stage, props: LineProps, parent?: Node): Shape {
  const { x1, y1, x2, y2, ...rest } = props;
  const pad = Math.ceil((rest.strokeWidth ?? 2) / 2) + 1;
  const x = Math.min(x1, x2) - pad;
  const y = Math.min(y1, y2) - pad;
  const d = `M${round(x1 - x)} ${round(y1 - y)}L${round(x2 - x)} ${round(y2 - y)}`;
  return path(
    stage,
    { name: "line", lineCap: "round", ...rest, x, y, w: Math.abs(x2 - x1) + 2 * pad, h: Math.abs(y2 - y1) + 2 * pad, d },
    parent,
  );
}

/**
 * The SVG path of an arc of radius `r` around `cx`, `cy`, from `start` to `end` (shares of a turn,
 * 0 at the top, clockwise); with `inner` > 0, a ring segment (a donut's slice).
 */
export function arcPath(cx: number, cy: number, r: number, start: number, end: number, inner = 0): string {
  const span = Math.max(0, Math.min(1, end - start));
  const point = (radius: number, t: number) => {
    const a = t * 2 * Math.PI;
    return `${round(cx + radius * Math.sin(a))} ${round(cy - radius * Math.cos(a))}`;
  };
  if (span >= 0.9999) {
    // A whole turn: two half arcs (one arc cannot end where it starts).
    const ring = (radius: number, sweep: number) =>
      `M${point(radius, 0)}A${round(radius)} ${round(radius)} 0 1 ${sweep} ${point(radius, 0.5)}A${round(radius)} ${round(radius)} 0 1 ${sweep} ${point(radius, 0)}Z`;
    return inner > 0 ? ring(r, 1) + ring(inner, 0) : ring(r, 1);
  }
  const large = span > 0.5 ? 1 : 0;
  const s = start;
  const e = start + span;
  if (inner > 0) {
    return `M${point(r, s)}A${round(r)} ${round(r)} 0 ${large} 1 ${point(r, e)}L${point(inner, e)}A${round(inner)} ${round(inner)} 0 ${large} 0 ${point(inner, s)}Z`;
  }
  return `M${round(cx)} ${round(cy)}L${point(r, s)}A${round(r)} ${round(r)} 0 ${large} 1 ${point(r, e)}Z`;
}

/**
 * After every pose, points `node` at the raster of `markup()` at the size it is drawn at (its
 * size times the scales of it and its parents and the canvas's pixel ratio, rounded up to a step). `null`: nothing to draw.
 */
export function follow(stage: Stage, node: Node, markup: () => string | null): void {
  stage.onFrame(() => {
    if (node.hidden) return;
    const m = markup();
    if (m === null || node.w <= 0 || node.h <= 0) {
      node.src = null;
      return;
    }
    // The canvas's pixels per composition pixel too (1 in a render; more in a zoomed studio preview).
    let s = stage.renderer.ratio || 1;
    for (let n: Node | null = node; n; n = n.parent) s *= n.scale;
    // Steps of 2^(1/4): a zoom from 1 to 2 rasterizes at most four sizes.
    const step = s > 1 ? 2 ** (Math.ceil(Math.log2(s) * 4 - 1e-9) / 4) : 1;
    node.src = urlOf(stage, m, node.w * step, node.h * step);
  }, true);
}

/** The size an SVG gives itself: `width`/`height` in pixels, else its `viewBox`. */
export function svgSize(markup: string): { width: number; height: number } {
  const tag = /<svg\b[^>]*>/i.exec(markup)?.[0] ?? "";
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  const px = (v: string | undefined) => (v && /^\s*[\d.]+(px)?\s*$/.test(v) ? parseFloat(v) : 0);
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const width = px(attr("width")) || (box && box.length === 4 ? box[2]! : 0);
  const height = px(attr("height")) || (box && box.length === 4 ? box[3]! : 0);
  return { width, height };
}

/**
 * Rasterizes an SVG at `w` x `h`: its root gets that size (its `viewBox`, or its own size as one,
 * keeps the drawing in place), it is drawn on a canvas kept on the CPU, and the pixels come back
 * premultiplied, as the renderer takes them.
 */
async function rasterize(markup: string, w: number, h: number): Promise<ImageBitmap> {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) {
    throw new Error("the SVG does not parse");
  }
  const own = svgSize(markup);
  if (!root.getAttribute("viewBox") && own.width > 0 && own.height > 0) root.setAttribute("viewBox", `0 0 ${own.width} ${own.height}`);
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: "image/svg+xml" }));
  try {
    const img = new Image(w, h);
    img.src = url;
    await img.decode();
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    return await createImageBitmap(ctx.getImageData(0, 0, w, h), { premultiplyAlpha: "premultiply" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
const escapeAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
