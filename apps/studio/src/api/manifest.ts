// What the static build (scripts/static.ts) writes and the static API (static.ts) reads. No imports
// but types: the build script runs it in Node.
import type { Asset, CheckReport, NodeSource, SceneAudio } from "./types.ts";

/** One composition as the static build wrote it. */
export interface StaticComposition {
  id: string;
  name: string;
  entry: string;
  data: string[];
  problems: CheckReport | null;
  /** The entry and its data files, by path relative to its folder. */
  files: Record<string, string>;
  assets: Asset[];
  /** The place in the source of each node, by its creation stack (see `stackKey`). */
  sources: Record<string, NodeSource>;
  /** The source of each track of the composition's `audio` list, in order. */
  audio: (SceneAudio["source"] | null)[];
}

export interface StaticManifest {
  compositions: StaticComposition[];
}

/**
 * A node's creation stack without the address of the page it ran in, which differs between the
 * build and the published site; the bundle, and so every line and column, is the same.
 */
export const stackKey = (at: string | undefined): string => (at ?? "").replace(/[a-z][a-z0-9+.-]*:\/\/[^\s()]*?\/app\.js/gi, "app.js");
