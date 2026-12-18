// The timeline's arithmetic: time codes, the ruler's marks, zoom, snapping, and where a clip lands
// when it is moved or trimmed. Everything is in whole frames; nothing here knows how it is drawn.

/** `0:03:12`: minutes, seconds, frames. */
export function timecode(frame: number, fps: number): string {
  const f = Math.max(0, Math.round(frame));
  const rate = Math.max(1, Math.round(fps));
  const seconds = Math.floor(f / rate);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(seconds / 60)}:${two(seconds % 60)}:${two(f % rate)}`;
}

/** The label of a mark on the ruler: seconds, or frames between them. */
export function tickLabel(frame: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  if (frame % rate !== 0) return `${frame % rate}f`;
  const s = frame / rate;
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface Tick {
  frame: number;
  /** A labelled mark. */
  major: boolean;
}

/** Frames between labelled marks, so they are at least `minGap` pixels apart, and between small ones. */
export function tickSteps(pxPerFrame: number, fps: number, minGap = 64): { major: number; minor: number } {
  const rate = Math.max(1, Math.round(fps));
  const parts = [1, 2, 5, 10, 15].filter((n) => n < rate && rate % n === 0);
  const steps = [...parts, ...[1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((s) => s * rate)];
  const major = steps.find((s) => s * pxPerFrame >= minGap) ?? steps[steps.length - 1]!;
  const minor = [10, 5, 4, 3, 2].map((n) => major / n).find((s) => Number.isInteger(s) && s * pxPerFrame >= 6) ?? major;
  return { major, minor };
}

/** The marks between two frames. */
export function ticks(from: number, to: number, pxPerFrame: number, fps: number): Tick[] {
  const { major, minor } = tickSteps(pxPerFrame, fps);
  const out: Tick[] = [];
  for (let f = Math.max(0, Math.floor(from / minor) * minor); f <= to; f += minor) out.push({ frame: f, major: f % major === 0 });
  return out;
}

export const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** The zoom that shows `duration` frames in `width` pixels. */
export const fitZoom = (width: number, duration: number) => width / Math.max(1, duration);
/** One frame is never wider than this, in pixels. */
export const MAX_ZOOM = 40;

/** A zoom step around `anchor` (pixels from the view's left): the frame under it stays there. */
export function zoomAt(view: { zoom: number; scroll: number }, factor: number, anchor: number, width: number, duration: number): { zoom: number; scroll: number } {
  const zoom = clamp(view.zoom * factor, Math.min(fitZoom(width, duration), MAX_ZOOM), MAX_ZOOM);
  const frame = (view.scroll + anchor) / view.zoom;
  return { zoom, scroll: clampScroll(frame * zoom - anchor, zoom, width, duration) };
}

export const clampScroll = (scroll: number, zoom: number, width: number, duration: number) => clamp(scroll, 0, duration * zoom - width);

/** The scroll that keeps `frame` in view, a little before the edge it would leave by. */
export function follow(scroll: number, frame: number, zoom: number, width: number, duration: number): number {
  const x = frame * zoom;
  if (x >= scroll && x <= scroll + width - 24) return scroll;
  return clampScroll(x < scroll ? x - 24 : x - width * 0.1, zoom, width, duration);
}

/** The snap point nearest `frame` within `reach` frames, or null. */
export function nearest(frame: number, points: readonly number[], reach: number): number | null {
  let best: number | null = null;
  for (const p of points) if (Math.abs(p - frame) <= reach && (best === null || Math.abs(p - frame) < Math.abs(best - frame))) best = p;
  return best;
}

/** A clip's place: its first frame and its length, on the video's timeline. */
export interface Span {
  from: number;
  duration: number;
}

export interface Edit extends Span {
  /** The point an end snapped to, to draw a guide at. */
  snapped: number | null;
}

export interface Limits {
  /** The first frame it may start at (its parent's start). */
  min: number;
  points: readonly number[];
  /** How near a point catches, in frames; 0 turns snapping off. */
  reach: number;
}

/** Moves a clip by `delta` frames; whichever end is nearer a snap point takes it. */
export function moveSpan(span: Span, delta: number, limits: Limits): Edit {
  const from = Math.round(span.from + delta);
  const a = limits.reach > 0 ? nearest(from, limits.points, limits.reach) : null;
  const b = limits.reach > 0 ? nearest(from + span.duration, limits.points, limits.reach) : null;
  const da = a === null ? Infinity : Math.abs(a - from);
  const db = b === null ? Infinity : Math.abs(b - from - span.duration);
  const wanted = a !== null && da <= db ? a : b !== null ? b - span.duration : from;
  const next = Math.max(limits.min, wanted);
  return { from: next, duration: span.duration, snapped: next !== wanted ? null : a !== null && da <= db ? a : b };
}

/** Moves a clip's start by `delta` frames; its end stays. At least one frame is left. */
export function trimStart(span: Span, delta: number, limits: Limits): Edit {
  const end = span.from + span.duration;
  const raw = Math.round(span.from + delta);
  const point = limits.reach > 0 ? nearest(raw, limits.points, limits.reach) : null;
  const from = clamp(point ?? raw, limits.min, end - 1);
  return { from, duration: end - from, snapped: from === point ? point : null };
}

/** Moves a clip's end by `delta` frames; its start stays. At least one frame is left. */
export function trimEnd(span: Span, delta: number, limits: Limits): Edit {
  const raw = Math.round(span.from + span.duration + delta);
  const point = limits.reach > 0 ? nearest(raw, limits.points, limits.reach) : null;
  const end = Math.max(span.from + 1, point ?? raw);
  return { from: span.from, duration: end - span.from, snapped: end === point ? point : null };
}

/** What an audio track's source needs for a new place: cutting its start also moves into the file. */
export function audioProps(before: Span, after: Span, track: { trimStart?: number; playbackRate?: number }, fps: number): Record<string, number> {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const props: Record<string, number> = {};
  if (after.from !== before.from) props.from = after.from;
  if (after.duration !== before.duration) {
    props.duration = round(after.duration / fps);
    if (after.from !== before.from) props.trimStart = Math.max(0, round((track.trimStart ?? 0) + ((after.from - before.from) / fps) * (track.playbackRate ?? 1)));
  }
  return props;
}

/** Puts spans in as few rows as they fit in without overlapping, in order; returns each one's row. */
export function packLanes(spans: readonly Span[]): number[] {
  const ends: number[] = [];
  return spans.map((s) => {
    let lane = ends.findIndex((end) => end <= s.from);
    if (lane < 0) lane = ends.length;
    ends[lane] = s.from + s.duration;
    return lane;
  });
}

/** The next whole frame of a step or a jump, inside the video. */
export const stepFrame = (frame: number, by: number, duration: number) => clamp(Math.round(frame) + by, 0, duration - 1);

/** Semantic color of a timeline marker, resolved through theme/look tokens. */
export type MarkerColor = "accent" | "warning" | "destructive" | "success";

/** A named cue point on the timeline ruler. */
export interface TimelineMarker {
  id: string;
  frame: number;
  label: string;
  color: MarkerColor;
}

/** Splits `span` at `at`, returning `[first, second]` when `at` falls strictly inside it. */
export function splitSpan(span: Span, at: number): [Span, Span] | null {
  const cut = Math.round(at);
  if (cut <= span.from || cut >= span.from + span.duration) return null;
  return [
    { from: span.from, duration: cut - span.from },
    { from: cut, duration: span.from + span.duration - cut },
  ];
}

/** Source props for splitting an audio track into two consecutive tracks at `at`. */
export function splitAudioProps(
  span: Span,
  at: number,
  track: {
    src: string;
    trimStart?: number;
    volume?: number;
    fadeIn?: number;
    fadeOut?: number;
    playbackRate?: number;
    loop?: boolean;
    loopLength?: number;
  },
  fps: number,
): { first: Record<string, unknown>; second: Record<string, unknown> } | null {
  const halves = splitSpan(span, at);
  if (!halves) return null;
  const [left, right] = halves;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const rate = track.playbackRate ?? 1;
  const leftSec = round(left.duration / fps);
  const rightSec = round(right.duration / fps);
  const nextTrim = Math.max(0, round((track.trimStart ?? 0) + (left.duration / fps) * rate));
  const first: Record<string, unknown> = {
    duration: leftSec,
    ...(track.fadeOut !== undefined ? { fadeOut: null } : {}),
  };
  const second: Record<string, unknown> = {
    src: track.src,
    from: right.from,
    trimStart: nextTrim,
    duration: rightSec,
    ...(track.volume !== undefined ? { volume: track.volume } : {}),
    ...(track.fadeOut !== undefined ? { fadeOut: track.fadeOut } : {}),
    ...(track.playbackRate !== undefined ? { playbackRate: track.playbackRate } : {}),
    ...(track.loop !== undefined ? { loop: track.loop } : {}),
    ...(track.loopLength !== undefined ? { loopLength: track.loopLength } : {}),
  };
  return { first, second };
}

/**
 * Where a marker's popup goes in the timeline's lane (`left` to `right`, `top` the ruler's bottom
 * edge, `bottom` the pane's): under the ruler, so the ruler and the marker's flag stay in sight,
 * beside the marker's line (`markerX`), on its right or else its left, the side that leaves the
 * playhead (`playX`) uncovered first. When neither side has room (a phone), it spans what it can at
 * the pane's bottom, away from the flags at the top.
 */
export function markerPopupPlace(o: { left: number; right: number; top: number; bottom: number; markerX: number; playX: number; width: number; height: number; gap: number }): { x: number; y: number } {
  const sides = [o.markerX + o.gap, o.markerX - o.gap - o.width].filter((x) => x >= o.left && x + o.width <= o.right);
  const clear = sides.find((x) => o.playX < x || o.playX > x + o.width);
  const x = clear ?? sides[0];
  if (x !== undefined) return { x, y: o.top + o.gap };
  return { x: Math.max(o.left, Math.min(o.markerX - o.width / 2, o.right - o.width)), y: Math.max(o.top + o.gap, o.bottom - o.gap - o.height) };
}
