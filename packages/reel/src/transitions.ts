// @js-stack/reel/transitions: parts of a video played one after the other, handing over with a
// fade (through a color), a crossfade, a slide or a wipe. The arithmetic is pure and shared with
// `@js-stack/reel/solid/transitions` and `@js-stack/reel/react/transitions`; `transitionSeries`
// builds it on the stage. Import it from "@js-stack/reel/transitions"; the core never imports it.
import type { Node } from "@js-stack/renderer";
import type { EasingFunction } from "./core/easing.ts";
import type { Sequence } from "./core/sequence.ts";
import type { SequenceBuild, Stage } from "./draw/stage.ts";

/** Where a slide comes from or a wipe moves to. */
export type TransitionDirection = "left" | "right" | "up" | "down";

/** How one part hands over to the next. */
export interface Transition {
  /**
   * `fade`: out to a color and in from it; `crossfade`: the next part fades in over this one;
   * `slide`: the next part slides in over this one (with `push`, it pushes this one out);
   * `wipe`: the next part is uncovered by an edge that moves across.
   */
  kind: "fade" | "crossfade" | "slide" | "wipe";
  /** Frames the hand-over takes. The two parts overlap by this many frames. */
  durationInFrames: number;
  /** Easing of the hand-over. Default ease in and out (cubic). */
  easing?: EasingFunction;
  /** `slide`: the side the next part moves toward (default `left`: it comes in from the right). `wipe`: the way the edge moves (default `right`). */
  direction?: TransitionDirection;
  /** `slide`: this part moves out with it. Default false. */
  push?: boolean;
  /** `fade`: the color it fades through. Default black. */
  color?: string;
}

type Options = Omit<Transition, "kind" | "durationInFrames"> & { durationInFrames?: number };

/** Out to a color (default black) and in from it. Default 20 frames. */
export const fade = (o: Options = {}): Transition => ({ kind: "fade", durationInFrames: 20, ...o });
/** The next part fades in over this one. Default 20 frames. */
export const crossfade = (o: Options = {}): Transition => ({ kind: "crossfade", durationInFrames: 20, ...o });
/** The next part slides in (default from the right, `direction: "left"`). Default 20 frames. */
export const slide = (o: Options = {}): Transition => ({ kind: "slide", durationInFrames: 20, ...o });
/** An edge uncovers the next part (default moving right). Default 20 frames. */
export const wipe = (o: Options = {}): Transition => ({ kind: "wipe", durationInFrames: 20, ...o });

const easeInOutCubic: EasingFunction = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** One part of a transition series. */
export interface TransitionPart {
  durationInFrames: number;
  /** How this part hands over to the next one (none: a cut). */
  transition?: Transition;
}

/** Where a part of a transition series plays, and its hand-overs. */
export interface PartTiming {
  from: number;
  durationInFrames: number;
  /** The hand-over from the previous part (it overlaps the start of this one). */
  in: Transition | null;
  /** The hand-over to the next part (it overlaps the end of this one). */
  out: Transition | null;
}

/**
 * Places the parts: each starts where the previous ends, minus the frames of the transition
 * between them (the two overlap that long). A transition longer than either part throws.
 */
export function transitionTimings(parts: readonly TransitionPart[], start = 0): PartTiming[] {
  let at = start;
  const out: PartTiming[] = [];
  parts.forEach((p, i) => {
    if (!Number.isInteger(p.durationInFrames) || p.durationInFrames <= 0) {
      throw new Error(`transitions: part ${i} needs a positive whole durationInFrames (got ${p.durationInFrames})`);
    }
    const prev = i > 0 ? (parts[i - 1]!.transition ?? null) : null;
    const t = i < parts.length - 1 ? (p.transition ?? null) : null;
    if (prev) at -= prev.durationInFrames;
    if (t && (t.durationInFrames > p.durationInFrames || t.durationInFrames > parts[i + 1]!.durationInFrames)) {
      throw new Error(`transitions: the transition after part ${i} (${t.durationInFrames} frames) is longer than a part it joins`);
    }
    if (t && !(t.durationInFrames >= 1)) throw new Error(`transitions: a transition needs durationInFrames >= 1`);
    out.push({ from: at, durationInFrames: p.durationInFrames, in: prev, out: t });
    at += p.durationInFrames;
  });
  return out;
}

/** The look of a part at one frame: where its group is, what of it shows, how opaque it is. */
export interface PartStyle {
  /** The part is not drawn (the first half of a fade into it, the second half of a fade out of it). */
  hidden: boolean;
  alpha: number;
  /** Offset of the part's group (a slide), and its clipping box (a wipe). */
  x: number;
  y: number;
  /** The visible box, in the video's pixels: the part's group is clipped to it when `clip`. */
  clip: boolean;
  clipX: number;
  clipY: number;
  clipW: number;
  clipH: number;
}

/** How far a transition is at `local` frames into it (0 to 1, eased). */
export function transitionProgress(t: Transition, local: number): number {
  const p = Math.max(0, Math.min(1, local / t.durationInFrames));
  return (t.easing ?? easeInOutCubic)(p);
}

/**
 * The style of a part at `frame` (its own timeline: 0 at its start), in a video `width` x
 * `height`: what its incoming and outgoing transitions do to it then.
 */
export function partStyle(part: PartTiming, frame: number, width: number, height: number): PartStyle {
  const s: PartStyle = { hidden: false, alpha: 1, x: 0, y: 0, clip: false, clipX: 0, clipY: 0, clipW: width, clipH: height };
  const { in: tin, out: tout } = part;
  if (tin && frame < tin.durationInFrames) {
    const p = transitionProgress(tin, frame);
    const dir = tin.direction;
    if (tin.kind === "crossfade") s.alpha = p;
    else if (tin.kind === "fade") s.hidden = frame < tin.durationInFrames / 2;
    else if (tin.kind === "slide") {
      const d = dir ?? "left";
      const [dx, dy] = d === "left" ? [1, 0] : d === "right" ? [-1, 0] : d === "up" ? [0, 1] : [0, -1];
      s.x = Math.round(dx * width * (1 - p));
      s.y = Math.round(dy * height * (1 - p));
    } else if (tin.kind === "wipe") {
      const d = dir ?? "right";
      s.clip = true;
      if (d === "right") s.clipW = Math.round(width * p);
      else if (d === "left") {
        s.clipW = Math.round(width * p);
        s.clipX = width - s.clipW;
      } else if (d === "down") s.clipH = Math.round(height * p);
      else {
        s.clipH = Math.round(height * p);
        s.clipY = height - s.clipH;
      }
    }
  }
  const outStart = part.durationInFrames - (tout?.durationInFrames ?? 0);
  if (tout && frame >= outStart) {
    const local = frame - outStart;
    const p = transitionProgress(tout, local);
    if (tout.kind === "fade") s.hidden ||= local >= tout.durationInFrames / 2;
    else if (tout.kind === "slide" && tout.push) {
      const d = tout.direction ?? "left";
      const [dx, dy] = d === "left" ? [-1, 0] : d === "right" ? [1, 0] : d === "up" ? [0, -1] : [0, 1];
      s.x += Math.round(dx * width * p);
      s.y += Math.round(dy * height * p);
    }
  }
  return s;
}

/**
 * The alpha of the color a fade goes through, at `frame` of the series (0 at its start, the
 * frame the `timings` count from): it rises over the first half of a fade and falls over the
 * second. With the color: `null` when no fade is on.
 */
export function fadeCover(timings: readonly PartTiming[], frame: number): { alpha: number; color: string } | null {
  for (const part of timings) {
    const t = part.out;
    if (!t || t.kind !== "fade") continue;
    const start = part.from + part.durationInFrames - t.durationInFrames;
    if (frame < start || frame >= start + t.durationInFrames) continue;
    const p = transitionProgress(t, frame - start);
    return { alpha: p < 0.5 ? p * 2 : (1 - p) * 2, color: t.color ?? "#000000" };
  }
  return null;
}

let nextSeries = 0;

/** One part of {@link transitionSeries}: its length, its scene, and how it hands over. */
export interface TransitionItem extends TransitionPart {
  /** Builds the part's scene, like `stage.sequence`'s build (its frame is 0 at the part's start). */
  build: SequenceBuild;
}

/** What {@link transitionSeries} made. */
export interface TransitionSeries {
  /** Each part's group (shown only during its run) and where it plays. */
  readonly parts: readonly { group: Node; timing: PartTiming }[];
  /** Frames from the first part's start to the last one's end. */
  readonly durationInFrames: number;
}

/**
 * Parts played one after the other on the stage (from `from`), each a sequence, each handing
 * over to the next with its `transition`. Later parts are drawn over earlier ones; the color of a
 * fade over both.
 */
export function transitionSeries(stage: Stage, items: readonly TransitionItem[], o: { from?: number } = {}): TransitionSeries {
  const { width, height } = stage.config;
  const from = o.from ?? 0;
  const timings = transitionTimings(items, from);
  const series = nextSeries++;
  const parts = items.map((item, i) => {
    const timing = timings[i]!;
    let inner: Node | null = null;
    const group = stage.sequence({ from: timing.from, durationInFrames: timing.durationInFrames }, async (s, t: Sequence) => {
      const pose = await item.build(s, t);
      // The part's nodes go in an inner group, so a wipe can clip the outer one and keep the
      // picture in place.
      const box = s.node({ w: width, h: height, name: `part ${i}` });
      for (const c of s.root.children.slice()) if (c !== box) box.insert(c);
      inner = box;
      return pose;
    });
    stage.annotate(group, { part: series });
    return { group, timing, inner: () => inner };
  });
  const cover = stage.node({ w: width, h: height, color: "#000000", alpha: 0, hidden: true, name: "transition fade" });
  // A fade's color is a cover to `reel check`: it dims what is under it on purpose.
  stage.annotate(cover, { kind: "cover" });
  stage.onFrame((frame) => {
    for (const p of parts) {
      const local = frame - p.timing.from;
      if (local < 0 || local >= p.timing.durationInFrames) continue;
      const st = partStyle(p.timing, local, width, height);
      const g = p.group;
      const inner = p.inner();
      if (st.hidden) g.hidden = true;
      g.alpha = st.alpha;
      g.clip = st.clip;
      g.x = st.x + st.clipX;
      g.y = st.y + st.clipY;
      g.w = st.clipW;
      g.h = st.clipH;
      if (inner) {
        inner.x = -st.clipX;
        inner.y = -st.clipY;
      }
    }
    const f = fadeCover(timings, frame);
    cover.hidden = f === null;
    if (f) {
      cover.color = f.color;
      cover.alpha = f.alpha;
    }
  });
  const last = timings[timings.length - 1];
  return { parts: parts.map(({ group, timing }) => ({ group, timing })), durationInFrames: last ? last.from + last.durationInFrames - from : 0 };
}
