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

/**
 * The runs of a deterministic render: they depend on the frames and the frame rate only (never on
 * how many pages run at once), so every way of rendering them gives the same file. About one run
 * per 5 s of video, at most 8; each starts on a key frame (every 2 s).
 */
export function fixedRuns(from: number, to: number, fps: number): Segment[] {
  const seconds = (to - from) / fps;
  return splitFrames(from, to, Math.min(8, Math.max(1, Math.round(seconds / 5))), Math.round(fps * 2));
}
