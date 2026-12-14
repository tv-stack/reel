/** A run of frames encoded by one encoder; it starts on a key frame. */
export interface Segment {
  /** Its place in the file: segments are written in this order. */
  index: number;
  from: number;
  /** The frame after the last. */
  to: number;
}

/**
 * Cuts frames `from` to `to` into `count` runs that start on key frames (multiples of
 * `keyFrameInterval` from `from`), as even as that allows.
 */
export function splitFrames(from: number, to: number, count: number, keyFrameInterval: number): Segment[] {
  const gops = Math.max(1, Math.ceil((to - from) / keyFrameInterval));
  const n = Math.max(1, Math.min(count, gops));
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const a = from + Math.round((gops * i) / n) * keyFrameInterval;
    const b = i === n - 1 ? to : from + Math.round((gops * (i + 1)) / n) * keyFrameInterval;
    out.push({ index: i, from: a, to: Math.min(b, to) });
  }
  return out;
}
