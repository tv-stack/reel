import type { EasingFunction } from "./easing.ts";

/** What happens to an input outside the input range. */
export type Extrapolate = "extend" | "clamp" | "identity";

export interface InterpolateOptions {
  /** Applied to the progress inside each segment of the range. Default linear. */
  easing?: EasingFunction;
  /** Below the first input. Default `clamp` (the usual need in video: hold the first value). */
  extrapolateLeft?: Extrapolate;
  /** Above the last input. Default `clamp`. */
  extrapolateRight?: Extrapolate;
}

/**
 * Maps `input` from `inputRange` to `outputRange` piece by piece: `interpolate(frame, [0, 30],
 * [0, 1])` fades in over the first second at 30 fps. The input range must increase; both ranges
 * have the same length (2 or more).
 */
export function interpolate(
  input: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  options: InterpolateOptions = {},
): number {
  const n = inputRange.length;
  if (n < 2 || n !== outputRange.length) {
    throw new Error(`interpolate: ranges need the same length, 2 or more (got ${n} and ${outputRange.length})`);
  }
  for (let i = 1; i < n; i++) {
    if (!(inputRange[i]! > inputRange[i - 1]!)) {
      throw new Error(`interpolate: inputRange must increase (${inputRange.join(", ")})`);
    }
  }
  const left = options.extrapolateLeft ?? "clamp";
  const right = options.extrapolateRight ?? "clamp";
  if (input < inputRange[0]!) {
    if (left === "clamp") return outputRange[0]!;
    if (left === "identity") return input;
  }
  if (input > inputRange[n - 1]!) {
    if (right === "clamp") return outputRange[n - 1]!;
    if (right === "identity") return input;
  }
  let i = 1;
  while (i < n - 1 && input > inputRange[i]!) i++;
  const x0 = inputRange[i - 1]!;
  const x1 = inputRange[i]!;
  const y0 = outputRange[i - 1]!;
  const y1 = outputRange[i]!;
  let t = (input - x0) / (x1 - x0);
  if (options.easing && t >= 0 && t <= 1) t = options.easing(t);
  return y0 + (y1 - y0) * t;
}
