// Clamped interpolation and a damped spring, so the moves match the other bench folders.
export function lerp(x: number, input: number[], output: number[], ease: (t: number) => number = (t) => t): number {
  if (x <= input[0]!) return output[0]!;
  for (let i = 1; i < input.length; i++) {
    if (x <= input[i]!) {
      const t = (x - input[i - 1]!) / (input[i]! - input[i - 1]!);
      return output[i - 1]! + (output[i]! - output[i - 1]!) * ease(t);
    }
  }
  return output[output.length - 1]!;
}

export const outCubic = (t: number) => 1 - (1 - t) ** 3;
export const outQuad = (t: number) => 1 - (1 - t) ** 2;

/** Mass 1, stiffness 100, the given damping, from 0 to 1 (as the other tools' spring). */
export function spring(frame: number, fps: number, damping: number): number {
  let x = 0;
  let v = 0;
  const steps = Math.round((frame / fps) * 1000);
  for (let i = 0; i < steps; i++) {
    const a = -100 * (x - 1) - damping * v;
    v += a / 1000;
    x += v / 1000;
  }
  return x;
}
