// @js-stack/reel/solid/transitions: `<TransitionSeries>` for Solid compositions, the parts of a
// video one after the other with a fade, crossfade, slide or wipe between them. The arithmetic is
// `@js-stack/reel/transitions`' own, so a frame looks the same as with `transitionSeries` on the
// stage or with the React components.
import { createContext, createRenderEffect, untrack, useContext, type Element } from "solid-js";
import { createComponent, createElement, insert } from "@tv-stack/renderer/solid";
import type { Node } from "@tv-stack/renderer";
import { Sequence, useCurrentFrame, useStage, useVideoConfig, type SequenceProps } from "../solid.ts";
import { fadeCover, partStyle, type PartTiming, type Transition } from "../transitions.ts";

export { crossfade, fade, slide, wipe, type Transition, type TransitionDirection } from "../transitions.ts";

interface Registry {
  series: number;
  parts: PartTiming[];
  at: number;
  last: Transition | null;
}

const RegistryContext = createContext<Registry | null>(null);
let nextSeries = 1_000_000;

export interface TransitionSeriesProps {
  /** First frame of the first part, on the parent's timeline. Default 0. */
  from?: number;
  children?: Element;
}

export interface TransitionSequenceProps {
  durationInFrames: number;
  /** How this part hands over to the next one (none: a cut). The two overlap by its length. */
  transition?: Transition;
  children?: Element;
}

function provide<T>(context: unknown, value: T, children: () => Element): Element {
  const provider = context as Parameters<typeof createComponent>[0];
  return createComponent(provider, {
    value,
    get children() {
      return children();
    },
  }) as Element;
}

/**
 * Plays its `<TransitionSeries.Sequence>` children one after the other; each hands over to the
 * next with its `transition`. A fade's color is drawn over both parts.
 */
export function TransitionSeries(props: TransitionSeriesProps): Element {
  const registry: Registry = { series: nextSeries++, parts: [], at: untrack(() => props.from ?? 0), last: null };
  const frame = useCurrentFrame();
  const config = useVideoConfig();
  const stage = useStage();
  const cover = createElement("view") as Node;
  cover.w = config.width;
  cover.h = config.height;
  cover.alpha = 0;
  (cover as unknown as { name: string }).name = "transition fade";
  createRenderEffect(
    () => fadeCover(registry.parts, frame()),
    (f) => {
      cover.hidden = f === null;
      if (f) {
        cover.color = f.color;
        cover.alpha = f.alpha;
      }
      // A fade's color is a cover to `reel check`: it dims what is under it on purpose.
      stage.adopt(cover);
      stage.annotate(cover, { kind: "cover" });
    },
  );
  const holder = createElement("view") as Node;
  holder.w = config.width;
  holder.h = config.height;
  insert(holder, [provide(RegistryContext, registry, () => props.children), cover] as unknown as Element);
  return holder as unknown as Element;
}

/** One part of a `<TransitionSeries>`. `durationInFrames` and `transition` are read once. */
TransitionSeries.Sequence = function TransitionSequence(props: TransitionSequenceProps): Element {
  const registry = useContext(RegistryContext);
  if (!registry) throw new Error("reel/solid: <TransitionSeries.Sequence> must be inside <TransitionSeries>");
  const frame = useCurrentFrame();
  const config = useVideoConfig();
  const stage = useStage();
  const duration = untrack(() => props.durationInFrames);
  const out = untrack(() => props.transition ?? null);
  const index = registry.parts.length;
  const from = registry.at - (registry.last?.durationInFrames ?? 0);
  const part: PartTiming = { from, durationInFrames: duration, in: registry.last, out };
  registry.parts.push(part);
  registry.at = from + duration;
  registry.last = out;
  const group = createElement("view") as Node;
  const inner = createElement("view") as Node;
  inner.w = config.width;
  inner.h = config.height;
  createRenderEffect(
    () => {
      const local = frame() - from;
      // The last part hands over to nothing.
      const timing = index === registry.parts.length - 1 ? { ...part, out: null } : part;
      return local >= 0 && local < duration ? partStyle(timing, local, config.width, config.height) : null;
    },
    (st) => {
      group.hidden = st === null || st.hidden;
      if (!st) return;
      group.alpha = st.alpha;
      group.clip = st.clip;
      group.x = st.x + st.clipX;
      group.y = st.y + st.clipY;
      group.w = st.clipW;
      group.h = st.clipH;
      inner.x = -st.clipX;
      inner.y = -st.clipY;
      stage.adopt(group);
      stage.annotate(group, { part: registry.series });
    },
  );
  const loc = untrack(() => (props as unknown as Record<string, unknown>)["data-loc"]);
  insert(
    inner,
    Sequence({
      from,
      durationInFrames: duration,
      "data-loc": loc,
      get children() {
        return props.children;
      },
    } as SequenceProps),
  );
  insert(group, inner as unknown as Element);
  return group as unknown as Element;
};
