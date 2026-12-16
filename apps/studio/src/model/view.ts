// Where the picture is in the preview pane: fitted, or zoomed and moved around.
import { clamp } from "./time.ts";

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

/** Zooms around a point of the pane: what is under it stays there. */
export function zoomView(view: View, factor: number, x: number, y: number, picture: Size, pane: Size): View {
  const p = placeOf(view, picture, pane);
  const zoom = clamp(p.scale * factor, MIN, MAX);
  const k = zoom / p.scale;
  const px = x - (x - p.x) * k;
  const py = y - (y - p.y) * k;
  return pan({ zoom, panX: px - (pane.width - p.width * k) / 2, panY: py - (pane.height - p.height * k) / 2 }, 0, 0, picture, pane);
}
