// Keyframes as the timeline and the curve editor read them: where each keyframe is on the video's
// timeline, the rows a layer's track opens into, the curve of an easing, and which layer a line of
// the code belongs to (the code pane selects it as the caret moves).
import { Easing, type EasingFunction } from "../../../../packages/reel/src/core/easing.ts";
import { spring } from "../../../../packages/reel/src/core/spring.ts";
import type { EasingCurve, EasingSpec, Keyframe, KeyframeTrack } from "../api/types.ts";
import type { Item, SceneIndex, Track } from "./scene.ts";

/** A keyframe the user picked: its layer, its prop and its place in the track. */
export interface KeyframeRef {
  key: string;
  prop: string;
  index: number;
}

export const sameKeyframe = (a: KeyframeRef | null, b: KeyframeRef | null) => !!a && !!b && a.key === b.key && a.prop === b.prop && a.index === b.index;

/** Where a call's frame 0 is on the video's timeline: its sequence's start (when it counts locally), plus its offset. */
export const trackOrigin = (item: Item, track: KeyframeTrack): number => (track.scope === "local" ? item.origin : 0) + track.offset;

/** A keyframe's frame on the video's timeline. */
export const keyframeFrame = (item: Item, track: KeyframeTrack, kf: Keyframe): number => trackOrigin(item, track) + kf.frame;

/** The frame a call counts for a frame on the video's timeline: what a moved keyframe writes. */
export const callFrame = (item: Item, track: KeyframeTrack, frame: number): number => Math.round(frame - trackOrigin(item, track));

/** The frames a keyframe can move to and keep its order: one past each neighbor (video frames). */
export function keyframeRange(item: Item, track: KeyframeTrack, index: number): { min: number; max: number } {
  const origin = trackOrigin(item, track);
  const prev = track.keyframes[index - 1];
  const next = track.keyframes[index + 1];
  // A spring's end is not a keyframe of its own: its start moves freely (from frame 0 of its count).
  if (track.kind === "spring") return { min: origin, max: Number.POSITIVE_INFINITY };
  return { min: prev ? origin + prev.frame + 1 : Number.NEGATIVE_INFINITY, max: next ? origin + next.frame - 1 : Number.POSITIVE_INFINITY };
}

// ---- Easing ----

export type EasingPreset = "linear" | "in" | "out" | "inOut" | "bezier" | "spring";
export const EASING_PRESETS: readonly EasingPreset[] = ["linear", "in", "out", "inOut", "bezier", "spring"];
export const EASING_CURVES: readonly EasingCurve[] = ["quad", "cubic", "sin", "exp", "circle"];

/** The control points of CSS's named curves, for a Bézier made from a preset. */
const BEZIER_OF: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
  inOut: [0.42, 0, 0.58, 1],
};
const EASE: [number, number, number, number] = [0.25, 0.1, 0.25, 1];

export const presetOf = (spec: EasingSpec): EasingPreset | "custom" => spec.kind;

/** The easing a preset gives, keeping what it can of the one before (its curve, its points, its spring). */
export function withPreset(spec: EasingSpec, preset: EasingPreset): EasingSpec {
  switch (preset) {
    case "linear":
      return { kind: "linear" };
    case "in":
    case "out":
    case "inOut":
      return { kind: preset, curve: "curve" in spec ? spec.curve : "cubic" };
    case "bezier":
      return spec.kind === "bezier" ? spec : { kind: "bezier", points: [...(BEZIER_OF[spec.kind] ?? EASE)] };
    default:
      return spec.kind === "spring" ? spec : { kind: "spring", damping: 12 };
  }
}

/** The function an easing is, from progress (0 to 1) to eased progress; null for code the studio cannot run. */
export function easingFunction(spec: EasingSpec, fps = 30, settle = 30): EasingFunction | null {
  switch (spec.kind) {
    case "linear":
      return Easing.linear;
    case "in":
    case "out":
    case "inOut":
      return Easing[spec.kind](Easing[spec.curve]);
    case "bezier":
      return Easing.bezier(...spec.points);
    case "spring": {
      const config = { ...(spec.damping !== undefined ? { damping: spec.damping } : {}), ...(spec.stiffness !== undefined ? { stiffness: spec.stiffness } : {}), ...(spec.mass !== undefined ? { mass: spec.mass } : {}) };
      return (t) => spring({ frame: t * settle, fps, config });
    }
    default:
      return null;
  }
}

/** `n + 1` points of an easing's curve, x and y in 0..1 (y may overshoot); null when it cannot be drawn. */
export function curvePoints(spec: EasingSpec, n = 64, fps = 30, settle = 30): { x: number; y: number }[] | null {
  const f = easingFunction(spec, fps, settle);
  if (!f) return null;
  return Array.from({ length: n + 1 }, (_, i) => ({ x: i / n, y: f(i / n) }));
}

/** The value a track has at a frame of its call (null when its values are not numbers the code says). */
export function valueAt(track: KeyframeTrack, frame: number, fps = 30): number | null {
  const kfs = track.keyframes;
  if (kfs.some((k) => k.value === null) || kfs.length < 2) return null;
  const first = kfs[0]!;
  const last = kfs.at(-1)!;
  if (track.kind === "spring") {
    const f = easingFunction(track.easing, fps, 1)!;
    // The spring's progress at `frame - start` frames: `easingFunction` takes progress times `settle` (1 here).
    return first.value! + (last.value! - first.value!) * (frame <= first.frame ? 0 : f(frame - first.frame));
  }
  if (frame <= first.frame) return first.value;
  if (frame >= last.frame) return last.value;
  let i = 1;
  while (i < kfs.length - 1 && frame > kfs[i]!.frame) i++;
  const a = kfs[i - 1]!;
  const b = kfs[i]!;
  const ease = easingFunction(track.easing, fps) ?? Easing.linear;
  return a.value! + (b.value! - a.value!) * ease((frame - a.frame) / (b.frame - a.frame));
}

// ---- Timeline rows ----

/** One animated prop under a timeline row. */
export interface KeyframeRow {
  /** `k:<item key>:<prop>`. */
  id: string;
  /** The row it opens from. */
  trackKey: string;
  item: Item;
  track: KeyframeTrack;
  /** It belongs to a layer inside the row's clip, not the clip itself: its name goes with the prop's. */
  inner: boolean;
}

/** The keyframe tracks of a timeline row: its clips' layers and the layers inside them (not inner sequences, which have rows of their own). */
export function keyframeRowsOf(track: Track): KeyframeRow[] {
  const out: KeyframeRow[] = [];
  const visit = (item: Item, inner: boolean) => {
    for (const kf of item.node.source?.keyframes ?? []) out.push({ id: `k:${item.key}:${kf.prop}`, trackKey: track.key, item, track: kf, inner });
    for (const child of item.children) if (!child.span) visit(child, true);
  };
  for (const clip of track.clips) if (clip.item) visit(clip.item, false);
  return out;
}

export type TimelineRow = { kind: "track"; key: string; track: Track; keys: number } | { kind: "keys"; key: string; row: KeyframeRow };

/** The timeline's rows: each track, and under each open one the keyframe tracks of what it shows. */
export function timelineRows(tracks: readonly Track[], expanded: ReadonlySet<string>): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const track of tracks) {
    const keys = track.kind === "layer" ? keyframeRowsOf(track) : [];
    rows.push({ kind: "track", key: track.key, track, keys: keys.length });
    if (keys.length && expanded.has(track.key)) for (const row of keys) rows.push({ kind: "keys", key: row.id, row });
  }
  return rows;
}

/** The timeline row a layer's keyframes are under: the row of its clip, or of the clip it is inside. */
export function trackKeyOf(tracks: readonly Track[], key: string): string | null {
  for (const track of tracks) for (const clip of track.clips) if (clip.key === key || key.startsWith(`${clip.key}.`)) return track.key;
  return null;
}

/** Every keyframe's video frame: the points a dragged keyframe catches on. */
export function keyframeFrames(index: SceneIndex, except?: KeyframeRef | null): number[] {
  const out: number[] = [];
  for (const item of index.all)
    for (const track of item.node.source?.keyframes ?? [])
      track.keyframes.forEach((kf, i) => {
        if (!(except && except.key === item.key && except.prop === track.prop && except.index === i)) out.push(keyframeFrame(item, track, kf));
      });
  return out;
}

// ---- Code to layer ----

/** Whether a node's file (relative to its composition's folder) is the file open in the code pane. */
export const sameFile = (nodeFile: string, path: string) => nodeFile === path || nodeFile.endsWith(`/${path}`) || path.endsWith(`/${nodeFile}`);

/**
 * The layer a line of `path` belongs to: one whose pose writes a prop on that line (`title.x = ...`)
 * first, else the innermost call or element that spans it. Nodes that share a call (a helper that
 * makes many) give the first of them, or the selected one when it is among them. Null for a line of
 * no layer.
 */
export function itemAtLine(index: SceneIndex, path: string, line: number, current: string | null = null): string | null {
  let best: { item: Item; tier: number; size: number } | null = null;
  for (const item of index.all) {
    const src = item.node.source;
    if (!src || !sameFile(src.file, path)) continue;
    const posed = Object.values(src.props).some((b) => b.kind === "expression" && b.line === line && b.line > (src.endLine ?? src.line)) || (src.keyframes ?? []).some((k) => k.line === line && k.line > (src.endLine ?? src.line));
    const end = src.endLine ?? src.line;
    const spans = line >= src.line && line <= end;
    if (!posed && !spans) continue;
    const tier = posed ? 0 : 1;
    const size = posed ? 0 : end - src.line;
    if (!best || tier < best.tier || (tier === best.tier && size < best.size)) best = { item, tier, size };
  }
  if (!best) return null;
  const chosen = best.item.node.source!;
  // A call that makes several nodes: keep the selected one when it is one of them.
  const cur = current ? index.byKey.get(current)?.node.source : undefined;
  if (cur && cur.file === chosen.file && cur.line === chosen.line && cur.column === chosen.column) return current;
  return best.item.key;
}
