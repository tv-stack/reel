// Resolves a SceneSnapshot (or raw NodeMeta.at stacks) from the studio player into source
// file:line:column locations (via SourceMap.trace) plus AST-classified editable-prop metadata.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { AudioTrackSnapshot, NodeSnapshot, SceneSnapshot, StudioConfig } from "../../studio/protocol.ts";
import { isUserFile, type SourceMap, type SourcePlace } from "../sourcemap.ts";
import { inspectNodeSource, parseSourceFile, type NodeSourceInfo, type PropBinding } from "./patch.ts";

/** Resolved source location + AST prop editability metadata for one scene node. */
export interface ResolvedNodeSource {
  /** Path relative to `projectRoot` (when inside it), else absolute path. */
  file: string;
  absFile: string;
  line: number;
  column: number;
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

export interface ResolvedSceneSnapshot {
  frame: number;
  config: StudioConfig;
  nodes: ResolvedNodeSnapshot[];
  audioTracks: AudioTrackSnapshot[];
}

function relTo(root: string, file: string): string {
  const r = relative(root, file);
  return r && !r.startsWith("..") ? r : file;
}

/** Resolves a single `at` string (V8 stack or `loc:file:line:col`) to user source frames. */
export function resolveStack(at: string | undefined, map: SourceMap | null): SourcePlace[] {
  if (!at) return [];
  if (at.startsWith("loc:")) {
    const m = /^loc:(.+):(\d+):(\d+)$/.exec(at);
    if (!m) return [];
    const place: SourcePlace = { file: resolve(m[1]!), line: Number(m[2]), column: Number(m[3]) };
    return isUserFile(place.file) ? [place] : [];
  }
  return map?.trace(at) ?? [];
}

/** Enriches every node in a `SceneSnapshot` with its source location and editable-prop AST bindings. */
export function resolveInspect(
  snapshot: SceneSnapshot,
  map: SourceMap | null,
  projectRoot: string,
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
    return {
      file: relTo(root, place.file),
      absFile: place.file,
      line: ast?.line ?? place.line,
      column: ast?.column ?? place.column,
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

  return {
    frame: snapshot.frame,
    config: snapshot.config,
    nodes: snapshot.nodes.map(visit),
    audioTracks: snapshot.audioTracks,
  };
}
