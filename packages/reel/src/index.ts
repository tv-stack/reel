// @js-stack/reel: the core API. Framework-agnostic and small: timing, easing, springs, seeded
// randomness, sequences and the composition. The drawing stage is only a type here; the
// runtime that draws lives in the bundle the CLI builds (or in `@js-stack/reel/browser`).
export { Easing, type EasingFunction } from "./core/easing.ts";
export { interpolate, type Extrapolate, type InterpolateOptions } from "./core/interpolate.ts";
export { spring, type SpringConfig, type SpringOptions } from "./core/spring.ts";
export { random, createRandom } from "./core/random.ts";
export { sequence, series, type Sequence, type SequenceTiming, type SeriesItem } from "./core/sequence.ts";
export { audioGain, type AudioTrack } from "./core/audio.ts";
export {
  seconds,
  type Composition,
  type CompositionConfig,
  type VideoContent,
  type Draw,
} from "./core/composition.ts";
export type { InputProps, InputValue, PropField, PropsSchema } from "./core/props.ts";
export type { MeasureStyle, SequenceBuild, Stage, StageNodeProps, TextFit } from "./draw/stage.ts";
export type { Node, NodeProps } from "@tv-stack/renderer";

import { defineComposition as define, type Composition } from "./core/composition.ts";
import type { InputProps } from "./core/props.ts";
import type { Stage } from "./draw/stage.ts";

/** Checks a composition drawn on the reel stage and returns it. `setup(stage, props)` gets its input props. */
export function defineComposition<P extends InputProps = InputProps>(composition: Composition<Stage, P>): Composition<Stage, P> {
  return define(composition);
}
