/** One audio track of a video: a file placed on the timeline and mixed into the soundtrack. */
export interface AudioTrack {
  /** URL of the file (served from `public/`): MP3, AAC/M4A, WAV, Ogg or anything the browser decodes. */
  src: string;
  /** Frame of the video where the track starts. Default 0. */
  from?: number;
  /** Seconds cut from the start of the file. Default 0. */
  trimStart?: number;
  /** Seconds of the file to play (after `trimStart`). Default: to the end of the file or the video. */
  duration?: number;
  /** Gain, 1 is the file as is. Default 1. */
  volume?: number;
  /** Seconds of fade in from silence at the start of the track. Default 0. */
  fadeIn?: number;
  /** Seconds of fade out to silence at its end. Default 0. */
  fadeOut?: number;
}

/** Checks an audio track and fills in its defaults. */
export function normalizeAudioTrack(t: AudioTrack): Required<Omit<AudioTrack, "duration">> & { duration: number | null } {
  const n = {
    src: t.src,
    from: t.from ?? 0,
    trimStart: t.trimStart ?? 0,
    duration: t.duration ?? null,
    volume: t.volume ?? 1,
    fadeIn: t.fadeIn ?? 0,
    fadeOut: t.fadeOut ?? 0,
  };
  if (!n.src) throw new Error("audio: src is required");
  if (!Number.isInteger(n.from) || n.from < 0) throw new Error(`audio: from must be a frame >= 0 (got ${n.from})`);
  for (const k of ["trimStart", "volume", "fadeIn", "fadeOut"] as const) {
    if (!(n[k] >= 0)) throw new Error(`audio: ${k} must be >= 0 (got ${n[k]})`);
  }
  if (n.duration !== null && !(n.duration > 0)) throw new Error(`audio: duration must be > 0 (got ${n.duration})`);
  return n;
}

/**
 * The gain of a track at `t` seconds into it (0 at its start), for a track that plays `length`
 * seconds: `volume`, ramped from 0 over `fadeIn` and down to 0 over `fadeOut`.
 */
export function audioGain(t: number, length: number, track: Pick<AudioTrack, "volume" | "fadeIn" | "fadeOut">): number {
  const volume = track.volume ?? 1;
  const fadeIn = track.fadeIn ?? 0;
  const fadeOut = track.fadeOut ?? 0;
  if (t < 0 || t > length) return 0;
  let g = volume;
  if (fadeIn > 0 && t < fadeIn) g *= t / fadeIn;
  if (fadeOut > 0 && t > length - fadeOut) g *= Math.max(0, (length - t) / fadeOut);
  return g;
}
