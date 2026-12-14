import { normalizeAudioTrack, type AudioTrack } from "./audio.ts";

/** The frame of a video: size, rate and length, and what goes with it. */
export interface CompositionConfig {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  /** Background color (`#rrggbb`, `#rrggbbaa` or `0xRRGGBBAA`). Default black. */
  background?: string | number;
  /** Audio tracks mixed into the video's soundtrack. Default none (a silent video, no audio track). */
  audio?: AudioTrack[];
  /**
   * What a text that does not fit its box does to a render: `warn` (default) prints a warning,
   * `error` fails the render. See `Stage.node` and `wrap`.
   */
  textOverflow?: "warn" | "error";
  /**
   * What the H.264 encoder is tuned for. `default`: motion, at the bitrate asked for. `detail`
   * (screen content): graphics, text and flat colors keep sharper edges, and the files are much
   * smaller (a third of the size on typical titles) or much better at the same size; but
   * `--bitrate` is mostly ignored on simple scenes, and scenes with large blurs or photos encode
   * 30 to 40% slower (titles about 10%). `reel render --content` overrides it.
   */
  content?: VideoContent;
}

/** What the encoder is tuned for: see `CompositionConfig.content`. */
export type VideoContent = "default" | "detail";

/** Sets every animated property for `frame`. It must depend on `frame` only. */
export type Draw = (frame: number) => void;

/**
 * A video: its frame, and `setup`, which builds the scene once (nodes, images) and returns the
 * function that poses it for any frame (or nothing, when sequences pose everything). `Ctx` is
 * what the drawing layer hands to `setup`.
 */
export interface Composition<Ctx = unknown> extends CompositionConfig {
  setup(ctx: Ctx): Draw | void | Promise<Draw | void>;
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
  if (typeof composition.setup !== "function") throw new Error("composition: setup must be a function");
  for (const track of composition.audio ?? []) normalizeAudioTrack(track);
  return composition;
}

/** Seconds to frames (rounded): `seconds(2, 30)` is 60. */
export function seconds(s: number, fps: number): number {
  return Math.round(s * fps);
}
