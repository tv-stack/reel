export interface SpringConfig {
  /** Default 1. */
  mass?: number;
  /** Default 100. */
  stiffness?: number;
  /** Default 10. */
  damping?: number;
}

export interface SpringOptions {
  frame: number;
  fps: number;
  config?: SpringConfig;
  /** Start value. Default 0. */
  from?: number;
  /** Rest value. Default 1. */
  to?: number;
  /** Frames before the spring starts (it holds `from` until then). Default 0. */
  delay?: number;
}

/**
 * The value of a damped spring released from `from` toward `to` with no velocity, at `frame`.
 * Closed form (no stepping), so any frame costs the same and gives the same value.
 */
export function spring({ frame, fps, config = {}, from = 0, to = 1, delay = 0 }: SpringOptions): number {
  const m = config.mass ?? 1;
  const k = config.stiffness ?? 100;
  const c = config.damping ?? 10;
  if (!(m > 0) || !(k > 0) || !(c >= 0)) throw new Error("spring: mass and stiffness must be > 0, damping >= 0");
  const t = Math.max(0, frame - delay) / fps;
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));
  // x(t) is the distance left to `to`, starting at 1 with zero velocity.
  let x: number;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    x = Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  } else if (zeta === 1) {
    x = Math.exp(-w0 * t) * (1 + w0 * t);
  } else {
    const s = w0 * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * w0 + s;
    const r2 = -zeta * w0 - s;
    x = (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }
  return to + (from - to) * x;
}
