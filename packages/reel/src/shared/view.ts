// What the studio's preview asks its player to draw: the part of the video it shows, at the size it
// shows it (times the screen's pixel ratio), so a zoomed preview stays sharp. Pure arithmetic, shared
// by the player (src/studio/frame.ts) and the studio (apps/studio).
import type { PreviewView } from "../studio/protocol.ts";

export type { PreviewView };

/** The most pixels the player's canvas holds for a view (3840x2160): safe for a phone's or a TV's GPU memory. */
export const VIEW_MAX_PIXELS = 3840 * 2160;
/** The longest side of the player's canvas, in pixels: what every GPU takes as a drawing buffer. */
export const VIEW_MAX_SIDE = 4096;
/** The least scale a view draws at: a picture shown smaller is still drawn at this. */
export const VIEW_MIN_SCALE = 0.1;

/** The whole video at `scale`. */
export const wholeView = (width: number, height: number, scale = 1): PreviewView => ({ x: 0, y: 0, w: width, h: height, scale });

/** Whether `w` x `h` composition pixels at `scale` fit the canvas's limits. */
export const fitsCanvas = (w: number, h: number, scale: number): boolean =>
  w * scale <= VIEW_MAX_SIDE && h * scale <= VIEW_MAX_SIDE && w * h * scale * scale <= VIEW_MAX_PIXELS;

/**
 * `view` as the player draws it, for a video of `width` x `height`: whole composition pixels inside
 * the video (at least 1 by 1), and a scale of at least {@link VIEW_MIN_SCALE} brought down until the
 * canvas fits {@link VIEW_MAX_PIXELS} and {@link VIEW_MAX_SIDE}.
 */
export function fitView(view: PreviewView, width: number, height: number): PreviewView {
  const x = Math.max(0, Math.min(width - 1, Math.floor(view.x)));
  const y = Math.max(0, Math.min(height - 1, Math.floor(view.y)));
  const w = Math.max(1, Math.min(width - x, Math.ceil(view.x + view.w) - x));
  const h = Math.max(1, Math.min(height - y, Math.ceil(view.y + view.h) - y));
  const most = Math.min(VIEW_MAX_SIDE / w, VIEW_MAX_SIDE / h, Math.sqrt(VIEW_MAX_PIXELS / (w * h)));
  const scale = Math.max(VIEW_MIN_SCALE, Math.min(Number.isFinite(view.scale) && view.scale > 0 ? view.scale : 1, most));
  return { x, y, w, h, scale };
}

/** Two views that draw the same pixels. */
export const sameView = (a: PreviewView, b: PreviewView): boolean =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && Math.abs(a.scale - b.scale) < 1e-6;

/** Whether `view` holds every pixel of `part` (composition pixels). */
export const covers = (view: PreviewView, part: { x: number; y: number; w: number; h: number }): boolean =>
  view.x <= part.x + 1e-6 && view.y <= part.y + 1e-6 && view.x + view.w >= part.x + part.w - 1e-6 && view.y + view.h >= part.y + part.h - 1e-6;
