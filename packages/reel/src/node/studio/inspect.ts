// Resolves a SceneSnapshot (or raw NodeMeta.at stacks) from the studio player into source
// file:line:column locations (via SourceMap.trace) plus AST-classified editable-prop metadata.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { AudioTrackSnapshot, NodeSnapshot, SceneSnapshot, StudioConfig } from "../../studio/protocol.ts";
import { isUserFile, parseLoc, type SourceMap, type SourcePlace } from "../sourcemap.ts";
import { inspectKeyframes, type KeyframeTrack } from "./keyframes.ts";
import { inspectAudio, inspectNodeSource, parseSourceFile, type NodeSourceInfo, type PropBinding } from "./patch.ts";

/** Resolved source location + AST prop editability metadata for one scene node. */
export interface ResolvedNodeSource {
  /** Path relative to `projectRoot` (when inside it), else absolute path. */
  file: string;
  absFile: string;
  line: number;
  column: number;
  /** The line its call or element ends on: the lines between belong to it in the code pane. */
  endLine?: number;
  /** Its props animated with `interpolate` or `spring`: the timeline's keyframes. */
  keyframes?: KeyframeTrack[];
  /** Call sites when the node was made inside a helper function (outermost last). */
  calledFrom?: string[];
  syntax?: NodeSourceInfo["syntax"];
  variableName?: string;
  tagName?: string;
  etag?: string;
  props: Record<string, PropBinding>;
}

/** A `NodeSnapshot` enriched with resolved source and AST editable-prop metadata. */
export interface ResolvedNodeSnapshot extends Omit<NodeSnapshot, "children"> {
  source?: ResolvedNodeSource;
  children: ResolvedNodeSnapshot[];
}

/** Where a track of the composition's `audio` list is in the source: `index` is what the audio patches take. */
export interface ResolvedAudioSource {
  file: string;
  index: number;
  etag: string;
  props: Record<string, PropBinding>;
}

/** An audio track; one the stage added in code (`stage.audio`, a clip's sound) has no `source`. */
export interface ResolvedAudioTrack extends AudioTrackSnapshot {
  source?: ResolvedAudioSource;
}

export interface ResolvedSceneSnapshot {
  frame: number;
  config: StudioConfig;
  nodes: ResolvedNodeSnapshot[];
  audioTracks: ResolvedAudioTrack[];
}

function relTo(root: string, file: string): string {
  const r = relative(root, file);
  return r && !r.startsWith("..") ? r : file;
}

/** Resolves a single `at` string (V8 stack or `loc:file:line:col`) to user source frames. */
export function resolveStack(at: string | undefined, map: SourceMap | null): SourcePlace[] {
  if (!at) return [];
  const loc = parseLoc(at);
  if (loc) {
    const place: SourcePlace = { file: resolve(loc.file), line: loc.line, column: loc.column };
    return isUserFile(place.file) ? [place] : [];
  }
  return map?.trace(at) ?? [];
}

/** Enriches every node in a `SceneSnapshot` with its source location and editable-prop AST bindings. */
export function resolveInspect(
  snapshot: SceneSnapshot,
  map: SourceMap | null,
  projectRoot: string,
  /** The composition's file, whose `audio` list the tracks are matched with. */
  entry?: string,
): ResolvedSceneSnapshot {
  const root = resolve(projectRoot);
  // Cache parsed ASTs per file during one inspect call so a scene with many nodes parses each file once.
  const cache = new Map<string, ReturnType<typeof parseSourceFile> | null>();
  const getParsed = (file: string) => {
    if (cache.has(file)) return cache.get(file)!;
    if (!existsSync(file)) {
      cache.set(file, null);
      return null;
    }
    try {
      const p = parseSourceFile(file);
      cache.set(file, p);
      return p;
    } catch {
      cache.set(file, null);
      return null;
    }
  };

  const resolveAt = (at: string | undefined): ResolvedNodeSource | undefined => {
    const trace = resolveStack(at, map);
    const place = trace[0];
    if (!place) return undefined;
    const callers = trace.slice(1, 3).map((t) => `${relTo(root, t.file)}:${t.line}`);
    const parsed = getParsed(place.file);
    const ast = parsed ? inspectNodeSource(place.file, place.line, place.column, parsed) : null;
    const keyframes = parsed && ast ? inspectKeyframes(parsed, ast.line, ast.column) : [];
    return {
      file: relTo(root, place.file),
      absFile: place.file,
      line: ast?.line ?? place.line,
      column: ast?.column ?? place.column,
      ...(ast ? { endLine: ast.endLine } : {}),
      ...(keyframes.length ? { keyframes } : {}),
      ...(callers.length ? { calledFrom: callers } : {}),
      ...(ast?.syntax ? { syntax: ast.syntax } : {}),
      ...(ast?.variableName ? { variableName: ast.variableName } : {}),
      ...(ast?.tagName ? { tagName: ast.tagName } : {}),
      ...(ast?.etag ? { etag: ast.etag } : {}),
      props: ast?.props ?? {},
    };
  };

  const visit = (node: NodeSnapshot): ResolvedNodeSnapshot => {
    const source = resolveAt(node.meta.at);
    return {
      ...node,
      ...(source ? { source } : {}),
      children: node.children.map(visit),
    };
  };

  // The composition's own tracks come first, in the order of its `audio` list.
  const parsedEntry = entry ? getParsed(entry) : null;
  const audio = parsedEntry ? inspectAudio(parsedEntry) : null;
  return {
    frame: snapshot.frame,
    config: snapshot.config,
    nodes: snapshot.nodes.map(visit),
    audioTracks: snapshot.audioTracks.map((track, index) => {
      const props = audio?.[index];
      return props ? { ...track, source: { file: relTo(root, entry!), index, etag: parsedEntry!.etag, props } } : track;
    }),
  };
}
