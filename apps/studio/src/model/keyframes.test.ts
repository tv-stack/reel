import { expect, test } from "vitest";
import type { EasingSpec, KeyframeTrack, NodeSource } from "../api/types.ts";
import { callFrame, curvePoints, easingFunction, itemAtLine, keyframeFrame, keyframeFrames, keyframeRange, timelineRows, trackKeyOf, valueAt, withPreset } from "./keyframes.ts";
import { buildTracks, indexScene } from "./scene.ts";
import { expression, node, scene } from "./testing.ts";

const track = (over: Partial<KeyframeTrack> = {}): KeyframeTrack => ({
  prop: "alpha",
  kind: "interpolate",
  line: 20,
  column: 7,
  scope: "composition",
  offset: 0,
  keyframes: [
    { frame: 0, value: 0, frameEditable: true, valueEditable: true },
    { frame: 10, value: 1, frameEditable: true, valueEditable: true },
    { frame: 30, value: 0.5, frameEditable: true, valueEditable: true },
  ],
  easing: { kind: "linear" },
  wrapped: false,
  editable: true,
  ...over,
});
const withSource = (n: ReturnType<typeof node>, source: Partial<NodeSource>) => ({ ...n, source: { ...n.source!, ...source } });

test("a keyframe's video frame: its sequence's start when it counts locally, and its offset", () => {
  const caption = withSource(node("caption"), { line: 8, endLine: 8, keyframes: [track({ scope: "local", offset: 5 })] });
  const act = { ...node("act", { run: [30, 90] }), children: [caption] };
  const index = indexScene(scene([act]));
  const item = index.byKey.get("0.0")!;
  const t = item.node.source!.keyframes![0]!;
  expect(keyframeFrame(item, t, t.keyframes[1]!)).toBe(30 + 5 + 10);
  expect(callFrame(item, t, 45)).toBe(10);
  expect(keyframeFrame(item, { ...t, scope: "composition" }, t.keyframes[1]!)).toBe(15);
  // A keyframe moves between its neighbors; a spring's start moves freely.
  expect(keyframeRange(item, t, 1)).toEqual({ min: 36, max: 64 });
  expect(keyframeRange(item, { ...t, kind: "spring" }, 0).max).toBe(Number.POSITIVE_INFINITY);
  expect(keyframeFrames(index, { key: "0.0", prop: "alpha", index: 0 })).toEqual([45, 65]);
});

test("timeline rows: a track with keyframes opens into one row per animated prop, inner layers included", () => {
  const title = withSource(node("title"), { keyframes: [track({ prop: "x" }), track()] });
  const caption = withSource(node("caption"), { keyframes: [track({ prop: "y" })] });
  const act = { ...node("act", { run: [30, 90] }), children: [caption] };
  const plain = node("plain");
  const index = indexScene(scene([title, act, plain]));
  const tracks = buildTracks(index);
  const closed = timelineRows(tracks, new Set());
  expect(closed.map((r) => r.kind)).toEqual(["track", "track", "track"]);
  expect(closed.map((r) => (r.kind === "track" ? r.keys : -1))).toEqual([0, 1, 2]);
  const open = timelineRows(tracks, new Set(tracks.map((t) => t.key)));
  expect(open.map((r) => (r.kind === "keys" ? `${r.row.item.node.label}.${r.row.track.prop}${r.row.inner ? "*" : ""}` : r.key))).toEqual(["l:2", "s:1", "caption.y*", "l:0", "title.x", "title.alpha"]);
  expect(trackKeyOf(tracks, "1.0")).toBe("s:1");
});

test("the value of a track between keyframes, with its easing; a spring's from its start", () => {
  expect(valueAt(track(), 5)).toBeCloseTo(0.5);
  expect(valueAt(track(), 20)).toBeCloseTo(0.75);
  expect(valueAt(track(), -4)).toBe(0);
  expect(valueAt(track(), 99)).toBe(0.5);
  expect(valueAt(track({ easing: { kind: "in", curve: "quad" } }), 5)).toBeCloseTo(0.25);
  expect(valueAt(track({ keyframes: [{ frame: 0, value: null, frameEditable: true, valueEditable: false }, { frame: 9, value: 1, frameEditable: true, valueEditable: true }] }), 3)).toBeNull();
  const spring = track({ kind: "spring", easing: { kind: "spring", damping: 26 }, keyframes: [{ frame: 10, value: 0, frameEditable: true, valueEditable: true }, { frame: 40, value: 100, frameEditable: false, valueEditable: true }] });
  expect(valueAt(spring, 10)).toBe(0);
  expect(valueAt(spring, 200)).toBeCloseTo(100, 0);
});

test("easing presets keep what they can, and every preset draws a curve from 0 to 1", () => {
  expect(withPreset({ kind: "out", curve: "quad" }, "in")).toEqual({ kind: "in", curve: "quad" });
  expect(withPreset({ kind: "linear" }, "inOut")).toEqual({ kind: "inOut", curve: "cubic" });
  expect(withPreset({ kind: "out", curve: "quad" }, "bezier")).toEqual({ kind: "bezier", points: [0, 0, 0.58, 1] });
  expect(withPreset({ kind: "linear" }, "spring")).toEqual({ kind: "spring", damping: 12 });
  for (const spec of [withPreset({ kind: "linear" }, "out"), { kind: "bezier", points: [0.3, 0, 0.2, 1] }, { kind: "linear" }] satisfies EasingSpec[]) {
    const pts = curvePoints(spec, 20)!;
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts.at(-1)!.y).toBeCloseTo(1);
  }
  // A spring overshoots on its way; custom code is not drawn.
  const springy = curvePoints({ kind: "spring", damping: 5 }, 60, 30, 30)!;
  expect(Math.max(...springy.map((p) => p.y))).toBeGreaterThan(1);
  expect(easingFunction({ kind: "custom", raw: "mine" })).toBeNull();
});

test("a line of the code names its layer: a pose line first, then the innermost call that spans it", () => {
  const title = withSource(node("title", { bindings: { alpha: { ...expression("alpha", "interpolate(...)"), line: 30 } } }), { line: 12, endLine: 14, keyframes: [track({ line: 31, prop: "x" })] });
  const caption = withSource(node("caption"), { line: 17, endLine: 17 });
  const act = withSource({ ...node("act", { run: [30, 90] }), children: [caption] }, { line: 16, endLine: 22 });
  const other = withSource(node("other"), { file: "other.ts", line: 13, endLine: 13 });
  const index = indexScene(scene([title, act, other]));
  expect(itemAtLine(index, "scene.ts", 13)).toBe("0");
  expect(itemAtLine(index, "scene.ts", 30)).toBe("0");
  expect(itemAtLine(index, "scene.ts", 31)).toBe("0");
  expect(itemAtLine(index, "scene.ts", 17)).toBe("1.0");
  expect(itemAtLine(index, "scene.ts", 20)).toBe("1");
  expect(itemAtLine(index, "scene.ts", 2)).toBeNull();
  expect(itemAtLine(index, "other.ts", 13)).toBe("2");
  // Nodes of one call: the first, or the selected one when it is among them.
  const shared = { file: "scene.ts", absFile: "/p/scene.ts", line: 40, column: 3, endLine: 40, props: {} };
  const bars = indexScene(scene([{ ...node("a"), source: shared }, { ...node("b"), source: shared }]));
  expect(itemAtLine(bars, "scene.ts", 40)).toBe("0");
  expect(itemAtLine(bars, "scene.ts", 40, "1")).toBe("1");
});
