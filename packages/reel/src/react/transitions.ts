// @js-stack/reel/react/transitions: `<TransitionSeries>` for React compositions, the parts of a
// video one after the other with a fade, crossfade, slide or wipe between them. The arithmetic is
// `@js-stack/reel/transitions`' own, so a frame looks the same as with `transitionSeries` on the
// stage or with the Solid components.
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import type { Node } from "@tv-stack/renderer";
import { Sequence, useCurrentFrame, useStage, useVideoConfig, type SequenceProps } from "../react.ts";
import { fadeCover, partStyle, transitionTimings, type Transition } from "../transitions.ts";

export { crossfade, fade, slide, wipe, type Transition, type TransitionDirection } from "../transitions.ts";

export interface TransitionSeriesProps {
  /** First frame of the first part, on the parent's timeline. Default 0. */
  from?: number;
  children?: ReactNode;
}

export interface TransitionSequenceProps {
  durationInFrames: number;
  /** How this part hands over to the next one (none: a cut). The two overlap by its length. */
  transition?: Transition;
  children?: ReactNode;
}

let nextSeries = 2_000_000;
const seriesIds = new WeakMap<object, number>();

/**
 * Plays its `<TransitionSeries.Sequence>` children one after the other; each hands over to the
 * next with its `transition`. A fade's color is drawn over both parts.
 */
export function TransitionSeries(props: TransitionSeriesProps): ReactElement {
  const frame = useCurrentFrame();
  const config = useVideoConfig();
  const stage = useStage();
  const { width, height } = config;
  const items = Children.toArray(props.children).map((child) => {
    if (!isValidElement<TransitionSequenceProps>(child) || child.type !== TransitionSequence) {
      throw new Error("reel/react: <TransitionSeries> takes only <TransitionSeries.Sequence> children");
    }
    return child;
  });
  const timings = transitionTimings(items.map((c) => ({ durationInFrames: c.props.durationInFrames, transition: c.props.transition })), props.from ?? 0);
  // One number per series for `reel check`, kept across frames by the stage it is on.
  let series = seriesIds.get(stage.root);
  if (series === undefined) seriesIds.set(stage.root, (series = nextSeries++));
  const id = series;
  const parts = items.map((child, i) => {
    const t = timings[i]!;
    const local = frame - t.from;
    const st = local >= 0 && local < t.durationInFrames ? partStyle(t, local, width, height) : null;
    return createElement(
      "view",
      {
        key: child.key ?? i,
        hidden: st === null || st.hidden,
        alpha: st?.alpha ?? 1,
        clip: st?.clip ?? false,
        x: st ? st.x + st.clipX : 0,
        y: st ? st.y + st.clipY : 0,
        w: st?.clipW ?? width,
        h: st?.clipH ?? height,
        ref: (n: Node | null) => {
          if (!n) return;
          stage.adopt(n);
          stage.annotate(n, { part: id });
        },
      },
      createElement(
        "view",
        { x: st ? -st.clipX : 0, y: st ? -st.clipY : 0, w: width, h: height },
        createElement(
          Sequence,
          {
            from: t.from,
            durationInFrames: t.durationInFrames,
            "data-loc": (child.props as unknown as Record<string, unknown>)["data-loc"],
          } as SequenceProps,
          child.props.children,
        ),
      ),
    );
  });
  const f = fadeCover(timings, frame);
  const cover = createElement("view", {
    key: "fade",
    w: width,
    h: height,
    hidden: f === null,
    color: f?.color ?? "#000000",
    alpha: f?.alpha ?? 0,
    name: "transition fade",
    ref: (n: Node | null) => {
      if (!n) return;
      // A fade's color is a cover to `reel check`: it dims what is under it on purpose.
      stage.adopt(n);
      stage.annotate(n, { kind: "cover" });
    },
  });
  return createElement("view", { w: width, h: height }, ...parts, cover);
}

/** One part of a `<TransitionSeries>`: its length, its scene, and how it hands over. */
function TransitionSequence(_props: TransitionSequenceProps): ReactElement {
  throw new Error("reel/react: <TransitionSeries.Sequence> must be a child of <TransitionSeries>");
}
TransitionSeries.Sequence = TransitionSequence;
