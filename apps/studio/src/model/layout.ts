// How the studio lays itself out by the window's width, and the arithmetic of a phone or tablet:
// the form factor, the panes' rectangles, the on-screen keyboard and the safe area, two-finger
// gestures on the preview, and the canvas's pixel ratio. Plain functions: the shell (ui/Shell.tsx)
// and the device's reading of the browser (lib/device.ts) use them, and the tests check them alone.
import { clamp } from "./time.ts";

/** Phone: one column with the panels in bottom sheets. Tablet: the stage and one panel column. Desktop: every pane. */
export type FormFactor = "phone" | "tablet" | "desktop";

/** Below this width (CSS pixels) the studio is a phone's. */
export const PHONE_MAX = 600;
/** Up to this width (inclusive) it is a tablet's; wider is the desktop's. */
export const TABLET_MAX = 1024;
/** The least size of anything a finger presses, in CSS pixels. */
export const TOUCH_TARGET = 44;

export function formFactor(width: number): FormFactor {
  if (width < PHONE_MAX) return "phone";
  if (width <= TABLET_MAX) return "tablet";
  return "desktop";
}

/** The sides of the window the device keeps for itself (a notch, the home bar), in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The fixed heights of a small screen's bars, from the theme's metrics. */
export interface Bars {
  top: number;
  transport: number;
  /** The phone's bottom tab bar. */
  tabs: number;
}

export interface PhoneLayout {
  top: Rect;
  preview: Rect;
  transport: Rect;
  timeline: Rect;
  tabs: Rect;
  /** The height of a bottom sheet over it. */
  sheet: number;
}

/** The least height the phone's timeline keeps, so one track and the ruler show. */
export const PHONE_TIMELINE_MIN = 96;

/**
 * A phone's column: the top bar, the picture as wide as the screen (as tall as its shape asks, but
 * never more than half the room), the transport, the timeline in what is left, and the tab bar on
 * the bottom inset. `height` is what the keyboard leaves.
 */
export function phoneLayout(width: number, height: number, aspect: number, bars: Bars, insets: Insets = NO_INSETS): PhoneLayout {
  const w = Math.max(0, width - insets.left - insets.right);
  const x = insets.left;
  const top: Rect = { x, y: insets.top, width: w, height: bars.top };
  const tabsHeight = bars.tabs + insets.bottom;
  const tabs: Rect = { x: 0, y: height - tabsHeight, width, height: tabsHeight };
  const room = Math.max(0, tabs.y - (top.y + top.height + 1) - bars.transport - 1);
  const wanted = Math.round(w / (aspect > 0 ? aspect : 16 / 9)) + 24;
  const previewHeight = Math.round(clamp(wanted, Math.min(120, room), Math.max(Math.min(120, room), Math.min(room - PHONE_TIMELINE_MIN, room * 0.55))));
  const preview: Rect = { x, y: top.y + top.height + 1, width: w, height: previewHeight };
  const transport: Rect = { x, y: preview.y + preview.height, width: w, height: bars.transport };
  const timelineY = transport.y + transport.height + 1;
  const timeline: Rect = { x, y: timelineY, width: w, height: Math.max(0, tabs.y - timelineY - 1) };
  const sheet = Math.round(clamp(height * 0.62, Math.min(240, height), Math.max(0, height - insets.top - 48)));
  return { top, preview, transport, timeline, tabs, sheet };
}

export interface TabletLayout {
  top: Rect;
  /** The stage column: preview, transport and timeline. */
  stage: Rect;
  /** The one panel column on the right. */
  panel: Rect;
}

/** The panel column of a tablet: a third of the width, never under 300 or over 400. */
export const tabletPanelWidth = (width: number) => Math.round(clamp(width * 0.38, 300, 400));

export function tabletLayout(width: number, height: number, bars: Bars, insets: Insets = NO_INSETS): TabletLayout {
  const x = insets.left;
  const w = Math.max(0, width - insets.left - insets.right);
  const top: Rect = { x, y: insets.top, width: w, height: bars.top };
  const y = top.y + top.height + 1;
  const h = Math.max(0, height - y - insets.bottom);
  const panelWidth = Math.min(tabletPanelWidth(w), Math.max(0, w - 240));
  return { top, stage: { x, y, width: w - panelWidth - 1, height: h }, panel: { x: x + w - panelWidth, y, width: panelWidth, height: h } };
}

/** The tablet's stage column, split: the timeline gets 38% of it, at least 120 and leaving the picture 200. */
export function tabletStage(height: number, transport: number): { preview: number; timeline: number } {
  const timeline = Math.round(clamp(height * 0.38, Math.min(120, height), Math.max(0, height - transport - 200)));
  return { preview: Math.max(0, height - timeline - transport - 1), timeline };
}

/**
 * How much of the window's bottom the on-screen keyboard covers: the layout viewport's height less
 * the visual viewport's bottom. Zero without a visual viewport, and for the browser's own bars
 * (anything under 80 pixels).
 */
export function keyboardInset(innerHeight: number, visual: { height: number; offsetTop: number } | null | undefined): number {
  if (!visual) return 0;
  const covered = Math.round(innerHeight - visual.height - visual.offsetTop);
  return covered >= 80 ? covered : 0;
}

/**
 * The canvas's device pixels per CSS pixel. A touch device draws at most 2 (its text still reads sharp
 * there) and within 2560x1440 device pixels, so a 3x phone does not fill nine pixels per CSS pixel;
 * a desktop keeps its screen's.
 */
export function pixelRatioOf(dpr: number, width: number, height: number, touch: boolean): number {
  const screen = dpr > 0 ? dpr : 1;
  if (!touch) return screen;
  return Math.max(1, Math.min(screen, 2, Math.sqrt((2560 * 1440) / Math.max(1, width * height))));
}

/** The preview's quality a new visitor starts on: half on a small screen or a touch device, else full. */
export const defaultPreviewQuality = (width: number, touch: boolean): 1 | 0.5 => (touch || width <= TABLET_MAX ? 0.5 : 1);

/** Two fingers on the preview: where each is, in the pane's coordinates. */
export interface Pinch {
  a: { x: number; y: number };
  b: { x: number; y: number };
}

/**
 * From one pair of fingers to the next: how much the picture grows (the ratio of their distances),
 * around which point (the new middle), and how far that middle moved (a two-finger pan).
 */
export function pinchStep(from: Pinch, to: Pinch): { factor: number; x: number; y: number; dx: number; dy: number } {
  const distance = (p: Pinch) => Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y);
  const mid = (p: Pinch) => ({ x: (p.a.x + p.b.x) / 2, y: (p.a.y + p.b.y) / 2 });
  const d0 = distance(from);
  const d1 = distance(to);
  const m0 = mid(from);
  const m1 = mid(to);
  return { factor: d0 > 4 && d1 > 4 ? d1 / d0 : 1, x: m1.x, y: m1.y, dx: m1.x - m0.x, dy: m1.y - m0.y };
}

/** A press this long without moving is a long press (the menu of what is under the finger). */
export const LONG_PRESS = 500;
/** How far a finger may wander and still be a long press, in CSS pixels. */
export const LONG_PRESS_SLOP = 10;
