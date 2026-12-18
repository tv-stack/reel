// What a backend that keeps projects itself offers beyond the studio's API: the static studio's
// browser backend (api/browser) lists, renames, removes, zips and opens folders as projects, and
// copies the examples the site ships. `reel studio` has none of it: its projects are folders.
import type { CompositionInfo } from "./types.ts";

export interface ProjectSummary {
  id: string;
  name: string;
  /** Milliseconds since 1970 of the last write. */
  updated: number;
  /** A folder on the computer, not kept in the browser. */
  folder: boolean;
}

/** An example the site ships, which a project can start from. */
export interface ExampleSummary {
  id: string;
  name: string;
}

export interface ProjectsApi {
  list(): Promise<ProjectSummary[]>;
  /** Whether this browser can open a folder on the computer as a project. */
  readonly canOpenFolder: boolean;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  exportZip(id: string): Promise<{ name: string; blob: Blob }>;
  importZip(blob: Blob, name: string): Promise<CompositionInfo>;
  /** Null when the user closed the picker. */
  openFolder(): Promise<CompositionInfo | null>;
  examples(): Promise<ExampleSummary[]>;
  copyExample(id: string): Promise<CompositionInfo>;
}
