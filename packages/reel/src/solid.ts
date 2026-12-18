// @js-stack/reel/solid: write a composition as Solid 2 JSX on the reel stage. Import it from
// "@js-stack/reel/solid"; the core never imports it. `solid-js`, `@solidjs/universal` and
// `@solidjs/compiler` are optional peers: install them to use this subpath. The CLI compiles
// `.tsx`/`.jsx` files with Solid's compiler (universal mode). For TypeScript, set
// `"jsx": "preserve"` and `"jsxImportSource": "@js-stack/reel/solid"`.
//
// Every frame sets one signal, the frame, and flushes: everything that reads `useCurrentFrame()`
// updates synchronously before the frame is drawn, so a frame still depends on its number only.
import {
  createContext,
  createMemo,
  createRenderEffect,
  createSignal,
  flush,
  untrack,
  useContext,
  type Accessor,
  type Element,
} from "solid-js";
import { createComponent, createElement, insert, renderInto } from "@tv-stack/renderer/solid";
import type { Node } from "@tv-stack/renderer";
import type { Composition, CompositionConfig } from "./core/composition.ts";
import type { InputProps } from "./core/props.ts";
import { sequence } from "./core/sequence.ts";
import type { Stage } from "./draw/stage.ts";

import type { ElementProps as RendererElementProps } from "@tv-stack/renderer/solid";

/** The props of `<view>` and `<text>`: the renderer's, and reel's `wrap`, `name` and `allowOverlap`. */
export interface ElementProps extends RendererElementProps {
  /** Text only: lines wrap at `w` (reported by `reel check` as `text-wrapped` when not set). */
  wrap?: boolean;
  /** A name for the node in `reel check`'s problems. */
  name?: string;
  /** It may overlap texts on purpose: `reel check` does not report `text-overlap` or `text-covered` for it. */
  allowOverlap?: boolean;
}

interface Timeline {
  /** The frame on this timeline (0 at the start of the innermost sequence). */
  frame: Accessor<number>;
  /** Length of this timeline in frames (the video's, or the innermost sequence's). */
  length: number;
  config: CompositionConfig;
  stage: Stage;
}

const TimelineContext = createContext<Timeline>();

/** `<Ctx value={value}>{children}</Ctx>` without JSX (a Solid 2 context is its own provider). */
function provide<T>(context: unknown, value: T, children: () => Element): Element {
  const provider = context as Parameters<typeof createComponent>[0];
  return createComponent(provider, {
    value,
    get children() {
      return children();
    },
  }) as Element;
}

function timeline(): Timeline {
  const t = useContext(TimelineContext);
  if (!t) throw new Error("reel/solid: use this inside a composition made with defineSolidComposition");
  return t;
}

/**
 * The current frame as a signal: 0 at the start of the video, or of the `<Sequence>` it is in.
 * Read it in JSX or in a memo; it changes once per drawn frame.
 */
export function useCurrentFrame(): Accessor<number> {
  return timeline().frame;
}

/** The composition's size, rate and length. */
export function useVideoConfig(): CompositionConfig {
  return timeline().config;
}

/** The stage the composition draws on (to `measure` text, `blur` an image, register `ready` work). */
export function useStage(): Stage {
  return timeline().stage;
}

export interface SequenceProps {
  /** First frame, on the parent's timeline. Default 0. */
  from?: number;
  /** Length in frames. Default: to the end. */
  durationInFrames?: number;
  children?: Element;
}

/**
 * Shows its children during frames `from` to `from + durationInFrames - 1`, where
 * `useCurrentFrame()` counts from 0. The children stay mounted (hidden outside the run), so their
 * images load before the first frame. `from` and `durationInFrames` are read once.
 */
export function Sequence(props: SequenceProps): Element {
  const parent = timeline();
  const t = untrack(() => sequence({ from: props.from, durationInFrames: props.durationInFrames }));
  const local = createMemo(() => t.local(parent.frame()));
  const group = createElement("view") as Node;
  group.w = parent.config.width;
  group.h = parent.config.height;
  (group as unknown as { name: string }).name = `sequence ${t.from}-${t.end - 1}`;
  const loc = untrack(() => (props as unknown as Record<string, unknown>)["data-loc"]);
  if (typeof loc === "string") (group as unknown as Record<string, unknown>)["data-loc"] = loc;
  parent.stage.adopt(group);
  parent.stage.annotate(group, { kind: "sequence", run: { from: t.from, end: t.end } });
  createRenderEffect(
    () => t.contains(parent.frame()),
    (on) => {
      group.hidden = !on;
    },
  );
  const length = Math.min(t.durationInFrames, Math.max(0, parent.length - t.from));
  insert(
    group,
    provide(TimelineContext, { ...parent, frame: local, length }, () => props.children),
  );
  return group as unknown as Element;
}

/** Runs `frame` through `map` for the children: the base of `<Loop>` and `<Freeze>`. */
function retime(map: (frame: number) => number, length: number, children: () => Element): Element {
  const parent = timeline();
  const frame = createMemo(() => map(parent.frame()));
  return provide(TimelineContext, { ...parent, frame, length }, children);
}

/** Plays its children's first `durationInFrames` frames over and over (`useCurrentFrame()` wraps). */
export function Loop(props: { durationInFrames: number; children?: Element }): Element {
  const d = untrack(() => Math.max(1, props.durationInFrames));
  return retime((f) => ((f % d) + d) % d, d, () => props.children);
}

/** Holds its children on one frame (`useCurrentFrame()` is always `frame`). */
export function Freeze(props: { frame: number; children?: Element }): Element {
  const f = untrack(() => props.frame);
  return retime(() => f, timeline().length, () => props.children);
}

/** Progress through the current sequence (or the video): 0 at its first frame, 1 at its last. */
export function useProgress(): Accessor<number> {
  const t = timeline();
  return createMemo(() => (t.length > 1 && Number.isFinite(t.length) ? Math.min(1, Math.max(0, t.frame() / (t.length - 1))) : 0));
}

/**
 * An alpha that fades in over the first `fadeIn` frames of the current sequence (or the video)
 * and out over its last `fadeOut` frames, as a signal.
 */
export function useFade(o: { fadeIn?: number; fadeOut?: number } = {}): Accessor<number> {
  const t = timeline();
  const fin = o.fadeIn ?? 0;
  const fout = o.fadeOut ?? 0;
  return createMemo(() => {
    const f = t.frame();
    const a = fin > 0 ? Math.min(1, Math.max(0, f / fin)) : 1;
    const end = Number.isFinite(t.length) ? t.length - 1 : Infinity;
    const b = fout > 0 ? Math.min(1, Math.max(0, (end - f) / fout)) : 1;
    return Math.min(a, b);
  });
}

interface SeriesState {
  next(durationInFrames: number, offset: number): number;
}
const SeriesContext = createContext<SeriesState | null>(null);

/** Plays its `<Series.Sequence>` children one after the other. */
export function Series(props: { from?: number; children?: Element }): Element {
  let at = untrack(() => props.from ?? 0);
  const state: SeriesState = {
    next(duration, offset) {
      const from = at + offset;
      at = from + duration;
      return from;
    },
  };
  return provide(SeriesContext, state, () => props.children);
}

export interface SeriesSequenceProps {
  durationInFrames: number;
  /** Frames from the end of the previous part: negative overlaps (a cross-fade). Default 0. */
  offset?: number;
  children?: Element;
}

/** One part of a `<Series>`: starts where the previous part ends (plus `offset`). */
Series.Sequence = function SeriesSequence(props: SeriesSequenceProps): Element {
  const series = useContext(SeriesContext);
  if (!series) throw new Error("reel/solid: <Series.Sequence> must be inside <Series>");
  const from = untrack(() => series.next(props.durationInFrames, props.offset ?? 0));
  const loc = untrack(() => (props as unknown as Record<string, unknown>)["data-loc"]);
  return Sequence({
    from,
    "data-loc": loc,
    get durationInFrames() {
      return props.durationInFrames;
    },
    get children() {
      return props.children;
    },
  } as SequenceProps);
};

/**
 * Puts a node made on the stage (a chart, a video, an SVG from `@js-stack/reel/charts`,
 * `/video`, `/svg`, made in `setup`) at this place in the JSX tree. `node` is read once.
 */
export function StageNode(props: { node: Node }): Element {
  return untrack(() => props.node) as unknown as Element;
}

/** A composition whose scene is a Solid component. */
export interface SolidComposition extends CompositionConfig {
  /** The scene: JSX of `<view>` and `<text>` (the renderer's node props). It gets the input props. */
  component: (props: InputProps) => Element;
  /** Runs before the component (load fonts, blur images: `await stage.blur(...)`), and its result is passed to it. */
  setup?: (stage: Stage) => unknown;
}

/** Makes a composition drawn by a Solid component. */
export function defineSolidComposition(c: SolidComposition): Composition<Stage> {
  const { component, setup, ...config } = c;
  return {
    ...config,
    async setup(stage, props) {
      await setup?.(stage);
      const [frame, setFrame] = createSignal(0);
      renderInto(
        () => provide(TimelineContext, { frame, config, stage, length: config.durationInFrames }, () => component(props)),
        stage.root,
      );
      flush();
      // Nodes made by JSX join the stage's checks (texts that do not fit, `reel check`).
      stage.adopt(stage.root);
      return (f: number) => {
        setFrame(f);
        flush();
        stage.adopt(stage.root);
      };
    },
  };
}
