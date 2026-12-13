/** An easing maps progress in [0, 1] to eased progress (0 at 0, 1 at 1). */
export type EasingFunction = (t: number) => number;

/** A cubic Bézier easing through (0, 0), (x1, y1), (x2, y2), (1, 1), as in CSS `cubic-bezier()`. */
function bezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    // Newton's method, then bisection if the slope is too flat.
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-7) return sampleY(t);
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-7) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

/** Easing functions and the operators that make more of them. */
export const Easing = {
  linear: (t: number) => t,
  quad: (t: number) => t * t,
  cubic: (t: number) => t * t * t,
  sin: (t: number) => 1 - Math.cos((t * Math.PI) / 2),
  exp: (t: number) => (t === 0 ? 0 : 2 ** (10 * (t - 1))),
  circle: (t: number) => 1 - Math.sqrt(1 - t * t),
  /** Goes a little back before going forward (`s` is how far, 1.70158 by default). */
  back:
    (s = 1.70158): EasingFunction =>
    (t) =>
      t * t * ((s + 1) * t - s),
  bezier,
  /** CSS `ease`. */
  ease: bezier(0.25, 0.1, 0.25, 1),
  /** Runs `easing` as is (accelerating). */
  in: (easing: EasingFunction): EasingFunction => easing,
  /** Runs `easing` backwards (decelerating). */
  out:
    (easing: EasingFunction): EasingFunction =>
    (t) =>
      1 - easing(1 - t),
  /** The first half accelerates, the second decelerates. */
  inOut:
    (easing: EasingFunction): EasingFunction =>
    (t) =>
      t < 0.5 ? easing(t * 2) / 2 : 1 - easing((1 - t) * 2) / 2,
};
