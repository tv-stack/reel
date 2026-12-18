// What the studio reads of the device it runs on: whether a finger is its main pointer, the sides
// the screen keeps for itself (a notch, the home bar), the on-screen keyboard, and the stage that
// follows all of them. The arithmetic is in model/layout.ts; this file only reads the browser.
// The same build runs in a browser tab, an installed web app and a native shell's web view.
import { onCleanup, type Accessor } from "solid-js";
import { useHost } from "@tv-ui/base";
import { cell, type Cell } from "./cell.ts";
import { keyboardInset, NO_INSETS, pixelRatioOf, type Insets } from "../model/layout.ts";

const media = (query: string) => typeof matchMedia === "function" && matchMedia(query).matches;

/**
 * A finger is the main pointer (a phone, a tablet): controls are sized for it, dialogs dock at the
 * bottom, and lists swipe. Read once, from what the device says of its pointer, never its size or
 * its user agent.
 */
export const COARSE = media("(pointer: coarse)");

/** A touch screen, whatever the main pointer (a laptop with one too): a finger swipes and pinches there. */
export const HAS_TOUCH = typeof navigator !== "undefined" && ((navigator.maxTouchPoints ?? 0) > 0 || media("(any-pointer: coarse)"));

/** The stage the studio lays out to: 1:1 CSS pixels, the height above the keyboard. */
export interface StudioStage {
  width: number;
  height: number;
  ratio: 1;
  pixelRatio: number;
}

/** The visual viewport, where the browser has one (and a test can stand one in). */
const visual = (): { height: number; offsetTop: number } | null => (typeof visualViewport === "object" && visualViewport ? visualViewport : null);

/** How much of the window the on-screen keyboard covers now. */
export const keyboardNow = () => (typeof innerHeight === "number" ? keyboardInset(innerHeight, visual()) : 0);

/** The stage for the window as it is now. */
export function studioStage(): StudioStage {
  if (typeof innerWidth !== "number") return { width: 1920, height: 1080, ratio: 1, pixelRatio: 1 };
  const height = Math.max(1, innerHeight - keyboardNow());
  return { width: innerWidth, height, ratio: 1, pixelRatio: pixelRatioOf(devicePixelRatio || 1, innerWidth, innerHeight, COARSE) };
}

/** The safe area's insets, read from the page's CSS `env(safe-area-inset-*)` through a probe. */
export function readInsets(): Insets {
  if (typeof document === "undefined" || !document.body) return NO_INSETS;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.append(probe);
  const s = getComputedStyle(probe);
  const px = (v: string) => Math.round(Number.parseFloat(v) || 0);
  const insets = { top: px(s.paddingTop), right: px(s.paddingRight), bottom: px(s.paddingBottom), left: px(s.paddingLeft) };
  probe.remove();
  return insets;
}

export interface Device {
  /** The safe area's insets; they change as the device turns. */
  insets: Cell<Insets>;
  /** How many pixels of the window's bottom the keyboard covers (0 when it is down). */
  keyboard: Cell<number>;
}

const same = (a: StudioStage, b: StudioStage) => a.width === b.width && a.height === b.height && a.pixelRatio === b.pixelRatio;
const sameInsets = (a: Insets, b: Insets) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

/**
 * Makes the stage follow the window and the keyboard, with no reload: the window's size, the
 * screen's pixel ratio, and the visual viewport (an on-screen keyboard that covers the page without
 * resizing it, as on iOS). The stage ends above the keyboard, so a docked sheet and the field being
 * edited stay in view; the canvas follows the visual viewport when the browser pans it. Call it once,
 * under the renderer's `render`.
 */
export function followDevice(): Accessor<StudioStage> & Device {
  const host = useHost();
  let last = studioStage();
  const stage = cell(last);
  const insets = cell<Insets>(readInsets());
  const keyboard = cell(keyboardNow());
  const apply = () => host.setViewport?.(last.width, last.height, last);
  apply();
  const update = () => {
    keyboard.set(keyboardNow());
    const now = readInsets();
    if (!sameInsets(now, insets.now())) insets.set(now);
    // The browser pans the visual viewport over the page to show the focused field: the canvas
    // moves with it, so what is drawn at the stage's top is at the top of what shows.
    const canvas = document.querySelector("canvas");
    const top = visual()?.offsetTop ?? 0;
    if (canvas) canvas.style.transform = top > 0 && keyboard.now() > 0 ? `translateY(${Math.round(top)}px)` : "";
    const next = studioStage();
    if (same(last, next)) return;
    last = next;
    apply();
    stage.set(next);
  };
  if (typeof addEventListener === "function") {
    let screen: MediaQueryList | undefined;
    const watchScreen = () => {
      screen?.removeEventListener?.("change", changed);
      screen = typeof matchMedia === "function" ? matchMedia(`(resolution: ${devicePixelRatio}dppx)`) : undefined;
      screen?.addEventListener?.("change", changed);
    };
    function changed() {
      watchScreen();
      update();
    }
    watchScreen();
    addEventListener("resize", changed);
    addEventListener("orientationchange", changed);
    const vv = typeof visualViewport === "object" ? visualViewport : null;
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    onCleanup(() => {
      removeEventListener("resize", changed);
      removeEventListener("orientationchange", changed);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      screen?.removeEventListener?.("change", changed);
    });
  }
  return Object.assign(() => stage(), { insets, keyboard });
}
