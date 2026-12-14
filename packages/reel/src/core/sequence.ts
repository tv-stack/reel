/** Where a run of frames sits on the timeline. */
export interface SequenceTiming {
  /** First frame of the run, on the parent's timeline. Default 0. */
  from?: number;
  /** Length in frames. Default: to the end of the video (Infinity). */
  durationInFrames?: number;
}

/** A run of frames: `from` up to (not including) `end`, with its own local frame count. */
export interface Sequence {
  readonly from: number;
  readonly durationInFrames: number;
  /** The frame after the last one (`from + durationInFrames`). */
  readonly end: number;
  /** Whether `frame` (on the parent's timeline) is inside the run. */
  contains(frame: number): boolean;
  /** `frame` on the run's own timeline: 0 at `from`. Not clamped. */
  local(frame: number): number;
  /** 0 at `from`, 1 at the last frame of the run, clamped to [0, 1]. */
  progress(frame: number): number;
}

/**
 * A run of frames on the timeline: `sequence({ from: 30, durationInFrames: 60 })` is frames 30 to
 * 89, whose `local(frame)` counts from 0. Pure: it only does the arithmetic.
 */
export function sequence({ from = 0, durationInFrames = Infinity }: SequenceTiming = {}): Sequence {
  if (!Number.isInteger(from)) throw new Error(`sequence: from must be an integer (got ${from})`);
  if (!(durationInFrames > 0) || (Number.isFinite(durationInFrames) && !Number.isInteger(durationInFrames))) {
    throw new Error(`sequence: durationInFrames must be a positive integer (got ${durationInFrames})`);
  }
  const end = from + durationInFrames;
  const last = Math.max(1, durationInFrames - 1);
  return {
    from,
    durationInFrames,
    end,
    contains: (frame) => frame >= from && frame < end,
    local: (frame) => frame - from,
    progress: (frame) => Math.min(1, Math.max(0, (frame - from) / last)),
  };
}

/** One part of a series. */
export interface SeriesItem {
  durationInFrames: number;
  /**
   * Frames to shift this part from the end of the previous one: negative overlaps them (for a
   * cross-fade), positive leaves a gap. Default 0. Later parts move with it.
   */
  offset?: number;
}

/**
 * Parts played one after the other: each starts where the previous one ends (plus its `offset`).
 * `series([{ durationInFrames: 60 }, { durationInFrames: 90, offset: -15 }])` gives frames 0 to 59
 * and 45 to 134. `start` is the first frame of the first part.
 */
export function series(items: readonly SeriesItem[], start = 0): Sequence[] {
  let at = start;
  return items.map((item) => {
    const s = sequence({ from: at + (item.offset ?? 0), durationInFrames: item.durationInFrames });
    at = s.end;
    return s;
  });
}
