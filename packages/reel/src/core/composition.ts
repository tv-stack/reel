/** The frame of a video: size, rate and length. */
export interface CompositionConfig {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  /** Background color (`#rrggbb` or `0xRRGGBBAA`). Default black. */
  background?: string | number;
}

/** Sets every animated property for `frame`. It must depend on `frame` only. */
export type Draw = (frame: number) => void;

/**
 * A video: its frame, and `setup`, which builds the scene once (nodes, images) and returns the
 * function that poses it for any frame. `Ctx` is what the drawing layer hands to `setup`.
 */
export interface Composition<Ctx = unknown> extends CompositionConfig {
  setup(ctx: Ctx): Draw | Promise<Draw>;
}

/** Checks a composition and returns it (typed). */
export function defineComposition<Ctx>(composition: Composition<Ctx>): Composition<Ctx> {
  const { width, height, fps, durationInFrames } = composition;
  const whole = (v: number) => Number.isInteger(v) && v > 0;
  if (!whole(width) || !whole(height) || width % 2 || height % 2) {
    throw new Error(`composition: width and height must be even positive integers (got ${width}x${height})`);
  }
  if (!(fps > 0)) throw new Error(`composition: fps must be > 0 (got ${fps})`);
  if (!whole(durationInFrames)) {
    throw new Error(`composition: durationInFrames must be a positive integer (got ${durationInFrames})`);
  }
  return composition;
}

/** Seconds to frames (rounded): `seconds(2, 30)` is 60. */
export function seconds(s: number, fps: number): number {
  return Math.round(s * fps);
}
