export { Easing, type EasingFunction } from "./core/easing.ts";
export { interpolate, type Extrapolate, type InterpolateOptions } from "./core/interpolate.ts";
export { spring, type SpringConfig, type SpringOptions } from "./core/spring.ts";
export { random, createRandom } from "./core/random.ts";
export {
  seconds,
  type Composition,
  type CompositionConfig,
  type Draw,
} from "./core/composition.ts";
export type { Stage } from "./draw/stage.ts";
export type { Node, NodeProps } from "@tv-stack/renderer";

import { defineComposition as define, type Composition } from "./core/composition.ts";
import type { Stage } from "./draw/stage.ts";

/** Checks a composition drawn on the reel stage and returns it. */
export function defineComposition(composition: Composition<Stage>): Composition<Stage> {
  return define(composition);
}
