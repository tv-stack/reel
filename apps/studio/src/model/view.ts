// Where the picture is in the preview pane: fitted, or zoomed and moved around.
import { clamp } from "./time.ts";
import { fitsCanvas, fitView, VIEW_MIN_SCALE, wholeView, type PreviewView } from "../../../../packages/reel/src/shared/view.ts";

export interface View {
  /** Stage pixels per composition pixel; null fits the picture in the pane. */
  zoom: number | null;
  /** How far the picture's middle is from the pane's middle. */
  panX: number;
  panY: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Place extends Size {
  x: number;
  y: number;
  scale: number;
}

export const FIT: View = { zoom: null, panX: 0, panY: 0 };
const MARGIN = 16;
const MIN = 0.05;
const MAX = 8;

export const fitScale = (picture: Size, pane: Size) => Math.max(0.01, Math.min((pane.width - 2 * MARGIN) / picture.width, (pane.height - 2 * MARGIN) / picture.height));

export function placeOf(view: View, picture: Size, pane: Size): Place {
  const scale = view.zoom ?? fitScale(picture, pane);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { scale, width, height, x: Math.round((pane.width - width) / 2 + view.panX), y: Math.round((pane.height - height) / 2 + view.panY) };
}

/** Moves the picture, never all the way out of the pane. */
export function pan(view: View, dx: number, dy: number, picture: Size, pane: Size): View {
  if (view.zoom === null) return view;
  const p = placeOf(view, picture, pane);
  const limit = (size: number, room: number) => Math.max(0, size / 2 + room / 2 - 48);
  return { ...view, panX: clamp(view.panX + dx, -limit(p.width, pane.width), limit(p.width, pane.width)), panY: clamp(view.panY + dy, -limit(p.height, pane.height), limit(p.height, pane.height)) };
}

/** How long a pan's glide takes to slow down by e (ms), once the finger leaves: a phone's. */
export const PAN_GLIDE_TIME = 325;
/** A glide stops below this speed (pixels per ms); a finger that left slower than it starts none. */
export const PAN_GLIDE_STOP = 0.05;

/**
 * The speed a finger left with (pixels per ms), from its last moves: those within the last 100 ms
 * before it lifted, so a finger that stopped before lifting starts no glide.
 */
export function releaseSpeed(moves: readonly { t: number; x: number; y: number }[], now: number): { x: number; y: number } {
  const last = moves[moves.length - 1];
  if (!last || now - last.t > 50) return { x: 0, y: 0 };
  let first = last;
  for (let i = moves.length - 1; i >= 0 && last.t - moves[i]!.t <= 100; i--) first = moves[i]!;
  const dt = last.t - first.t;
  return dt > 0 ? { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt } : { x: 0, y: 0 };
}

/** One frame of a glide of `dt` ms at speed `v`: how far it moves, its speed after, and whether it stops. */
export function glideStep(v: { x: number; y: number }, dt: number): { dx: number; dy: number; v: { x: number; y: number }; done: boolean } {
  const k = Math.exp(-dt / PAN_GLIDE_TIME);
  const next = { x: v.x * k, y: v.y * k };
  return { dx: v.x * PAN_GLIDE_TIME * (1 - k), dy: v.y * PAN_GLIDE_TIME * (1 - k), v: next, done: Math.hypot(next.x, next.y) < PAN_GLIDE_STOP };
}

/** Zooms around a point of the pane: what is under it stays there. */
export function zoomView(view: View, factor: number, x: number, y: number, picture: Size, pane: Size): View {
  const p = placeOf(view, picture, pane);
  const zoom = clamp(p.scale * factor, MIN, MAX);
  const k = zoom / p.scale;
  const px = x - (x - p.x) * k;
  const py = y - (y - p.y) * k;
  return pan({ zoom, panX: px - (pane.width - p.width * k) / 2, panY: py - (pane.height - p.height * k) / 2 }, 0, 0, picture, pane);
}

/**
 * What the player draws for the picture at `place` in a pane of `pane` (stage pixels), on a canvas of
 * `pixelRatio` device pixels per stage pixel, at `quality` (1, 1/2, 1/4): the whole video at the size
 * it shows, when that fits the canvas's limits; else the part that shows, with half a pane to spare
 * on each side for a pan (dropped when the limits ask), at the size it shows. `shown` is the part that
 * shows, in composition pixels: a view that covers it at the same scale needs no new drawing.
 */
export function renderView(place: Place, pane: Size, picture: Size, pixelRatio: number, quality: number): { view: PreviewView; shown: { x: number; y: number; w: number; h: number } } {
  const scale = Math.max(VIEW_MIN_SCALE, place.scale * Math.max(1, pixelRatio) * quality);
  const x0 = clamp(-place.x / place.scale, 0, picture.width);
  const y0 = clamp(-place.y / place.scale, 0, picture.height);
  const x1 = clamp((pane.width - place.x) / place.scale, 0, picture.width);
  const y1 = clamp((pane.height - place.y) / place.scale, 0, picture.height);
  const shown = { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  if (fitsCanvas(picture.width, picture.height, scale)) return { view: fitView(wholeView(picture.width, picture.height, scale), picture.width, picture.height), shown };
  const spare = { x: shown.w / 2, y: shown.h / 2 };
  let part = { x: shown.x - spare.x, y: shown.y - spare.y, w: shown.w + 2 * spare.x, h: shown.h + 2 * spare.y };
  if (!fitsCanvas(Math.min(part.w, picture.width), Math.min(part.h, picture.height), scale)) part = shown;
  return { view: fitView({ ...part, scale }, picture.width, picture.height), shown };
}
