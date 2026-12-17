// The scene as the panels read it: each node with a key that lasts while its player runs, the parts
// of the timeline, and how keys carry over to the scene of the next version after an edit.
import type { NodeSnapshot, Scene, SceneAudio, SceneNode, SceneSnapshot } from "../api/types.ts";
import { packLanes, type Span } from "./time.ts";

export type NodeKind = "sequence" | "cover" | "video" | "text" | "image" | "group" | "box";

/** One node with its place in the tree. */
export interface Item {
  /** Its place in the tree: `"2"`, `"2.0"`. */
  key: string;
  node: SceneNode;
  kind: NodeKind;
  parent: Item | null;
  children: Item[];
  /** Its own run on the video's timeline, when it is a sequence. */
  span: Span | null;
  /** The frame its local frame 0 is at: its own start for a sequence, else its nearest sequence's. */
  origin: number;
}

export interface SceneIndex {
  scene: Scene;
  roots: Item[];
  byKey: Map<string, Item>;
  byId: Map<number, Item>;
  /** Every item, parents before children. */
  all: Item[];
}

export function kindOf(node: NodeSnapshot | SceneNode): NodeKind {
  if (node.meta.kind === "sequence") return "sequence";
  if (node.meta.kind === "cover") return "cover";
  if (node.meta.kind === "video") return "video";
  if (node.props.text !== null) return "text";
  if (node.props.src !== null) return "image";
  return node.children.length ? "group" : "box";
}

export function indexScene(scene: Scene): SceneIndex {
  const byKey = new Map<string, Item>();
  const byId = new Map<number, Item>();
  const all: Item[] = [];
  const length = scene.config.durationInFrames;
  const visit = (nodes: SceneNode[], parent: Item | null): Item[] =>
    nodes.map((node, i) => {
      const run = node.meta.run;
      const base = parent?.origin ?? 0;
      const from = run ? base + run.from : 0;
      // A run without an end comes back as null from JSON: it lasts to the video's end.
      const end = run ? (Number.isFinite(run.end as number | null) && run.end !== null ? base + run.end : length) : 0;
      const item: Item = {
        key: parent ? `${parent.key}.${i}` : String(i),
        node,
        kind: kindOf(node),
        parent,
        children: [],
        span: run ? { from, duration: Math.max(1, end - from) } : null,
        origin: run ? from : base,
      };
      byKey.set(item.key, item);
      byId.set(node.id, item);
      all.push(item);
      item.children = visit(node.children, item);
      return item;
    });
  const roots = visit(scene.nodes, null);
  return { scene, roots, byKey, byId, all };
}

/** The scene at another frame of the same player: new places and values, the sources known already. `null` when it has a node not seen before. */
export function mergeSnapshot(scene: Scene, snapshot: SceneSnapshot): Scene | null {
  const sources = new Map<number, SceneNode["source"]>();
  const collect = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      sources.set(n.id, n.source);
      collect(n.children);
    }
  };
  collect(scene.nodes);
  let unknown = false;
  const visit = (nodes: NodeSnapshot[]): SceneNode[] =>
    nodes.map((n) => {
      if (!sources.has(n.id)) unknown = true;
      const source = sources.get(n.id);
      return { ...n, ...(source ? { source } : {}), children: visit(n.children) };
    });
  const nodes = visit(snapshot.nodes);
  return unknown ? null : { ...scene, frame: snapshot.frame, nodes };
}

/** What stays the same of a node from one version to the next. */
const signature = (item: Item) =>
  [item.key.split(".").length, item.node.meta.kind, item.node.meta.name ?? "", item.node.source?.variableName ?? "", item.node.source?.tagName ?? "", item.node.source?.file ?? "", item.kind].join("|");

/** Where each item of one version is in the next: the longest run of items that match, in order. */
export function matchItems(before: readonly Item[], after: readonly Item[]): Map<string, string> {
  const out = new Map<string, string>();
  const a = before.map(signature);
  const b = after.map(signature);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) out.set(before[start]!.key, after[start++]!.key);
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) out.set(before[--endA]!.key, after[--endB]!.key);
  const n = endA - start;
  const m = endB - start;
  if (!n || !m || n * m > 4_000_000) return out;
  const width = m + 1;
  const best = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      best[i * width + j] = a[start + i] === b[start + j] ? best[(i + 1) * width + j + 1]! + 1 : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i] === b[start + j]) out.set(before[start + i++]!.key, after[start + j++]!.key);
    else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++;
    else j++;
  }
  return out;
}

/** One bar on the timeline. */
export interface Clip {
  /** The item's key, or `audio:<n>`. */
  key: string;
  kind: NodeKind | "audio";
  label: string;
  span: Span;
  /** The frame its source counts `from` from (its parent sequence's start). */
  origin: number;
  item: Item | null;
  audio: SceneAudio | null;
  /** The index among the scene's audio tracks. */
  audioIndex: number;
}

export interface Track {
  key: string;
  kind: "layer" | "audio";
  /** How deep its sequence is in others: the label is set in by it. */
  depth: number;
  clips: Clip[];
}

/**
 * The timeline's rows, the front of the picture first: one per layer that shows all along, and the
 * sequences of one parent packed in as few rows as they fit in. The audio tracks come last.
 */
export function buildTracks(index: SceneIndex): Track[] {
  const { scene } = index;
  const { durationInFrames, fps } = scene.config;
  const tracks: Track[] = [];
  const clipOf = (item: Item, span: Span): Clip => ({
    key: item.key,
    kind: item.kind,
    label: item.node.label,
    span,
    origin: item.parent?.origin ?? 0,
    item,
    audio: null,
    audioIndex: -1,
  });
  // The sequences right under `items`, looking through plain groups.
  const sequencesOf = (items: Item[]): Item[] => items.flatMap((i) => (i.span ? [i] : sequencesOf(i.children)));
  const addSequences = (items: Item[], depth: number) => {
    const spans = items.map((i) => i.span!);
    const lanes = packLanes(spans);
    const count = Math.max(-1, ...lanes) + 1;
    for (let lane = count - 1; lane >= 0; lane--) {
      const own = items.filter((_, i) => lanes[i] === lane);
      tracks.push({ key: `s:${own[0]!.key}`, kind: "layer", depth, clips: own.map((i) => clipOf(i, i.span!)) });
      const inner = own.flatMap((i) => sequencesOf(i.children));
      if (inner.length) addSequences(inner, depth + 1);
    }
  };
  // Runs of sequences beside each other in the tree share rows; a plain layer keeps its own.
  let run: Item[] = [];
  const flush = () => {
    if (run.length) addSequences(run.toReversed(), 0);
    run = [];
  };
  for (const item of index.roots.toReversed()) {
    if (item.span) {
      run.push(item);
      continue;
    }
    flush();
    tracks.push({ key: `l:${item.key}`, kind: "layer", depth: 0, clips: [clipOf(item, { from: 0, duration: durationInFrames })] });
    const inner = sequencesOf(item.children);
    if (inner.length) addSequences(inner, 1);
  }
  flush();
  const audio = scene.audioTracks.map((track, i): Clip => {
    const left = Math.max(1, durationInFrames - track.from);
    const length = track.loop ? (track.loopLength ?? track.duration) : track.duration;
    return {
      key: `audio:${i}`,
      kind: "audio",
      label: track.src.split("/").pop() || track.src,
      span: { from: track.from, duration: length === undefined || !Number.isFinite(length) ? left : Math.max(1, Math.round(length * fps)) },
      origin: 0,
      item: null,
      audio: track,
      audioIndex: i,
    };
  });
  const lanes = packLanes(audio.map((c) => c.span));
  for (let lane = 0; lane < Math.max(0, ...lanes.map((l) => l + 1)); lane++) tracks.push({ key: `a:${lane}`, kind: "audio", depth: 0, clips: audio.filter((_, i) => lanes[i] === lane) });
  return tracks;
}

/** The frames a dragged clip catches on: both ends of the others, the playhead, markers, and the video's ends. */
export function snapPoints(
  tracks: readonly Track[],
  except: string,
  playhead: number,
  duration: number,
  markers: readonly { frame: number }[] = [],
): number[] {
  const points = new Set([0, duration, Math.round(playhead)]);
  for (const m of markers) points.add(Math.round(m.frame));
  for (const t of tracks)
    for (const c of t.clips) {
      // A sequence inside the dragged one moves with it.
      if (c.key === except || c.key.startsWith(`${except}.`)) continue;
      points.add(c.span.from);
      points.add(c.span.from + c.span.duration);
    }
  return [...points];
}

/** The front-most item drawn at a point of the composition, for a click on the preview. */
export function hitTest(index: SceneIndex, x: number, y: number): Item | null {
  for (const item of index.all.toReversed()) {
    const { node } = item;
    if (!node.visible || node.worldAlpha < 0.02 || item.kind === "sequence" || item.kind === "cover" || item.kind === "group") continue;
    const r = node.screenRect;
    if (x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h) return item;
  }
  return null;
}
