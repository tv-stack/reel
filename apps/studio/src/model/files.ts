// Pure helpers for the composition's source and data files and their hierarchical folder tree.
import type { TreeViewItem } from "@tv-ui/component";
import type { CompositionInfo } from "../api/types.ts";
import type { SceneIndex } from "./scene.ts";

export type FileIconKind = "folder" | "code" | "json" | "file";

/** Unique relative paths of the composition's entry, referenced local modules, data files and open tabs. */
export function projectFiles(
  info: CompositionInfo | null,
  index: SceneIndex | null,
  openTabs: readonly string[] = [],
  activePath: string | null = null,
): string[] {
  if (!info) return [];
  const others = (index?.all ?? [])
    .map((i) => i.node.source?.file)
    .filter((f): f is string => !!f && !f.startsWith(".."));
  return [...new Set([info.entry, ...others, ...info.data, ...openTabs, ...(activePath ? [activePath] : [])])];
}

export const isFolderValue = (value: string): boolean => value.startsWith("dir:");

export function fileIconKind(path: string): FileIconKind {
  if (path.endsWith(".json")) return "json";
  if (/\.(tsx?|jsx?|mjs|cjs)$/.test(path)) return "code";
  return "file";
}

interface Branch {
  name: string;
  value: string;
  dirs: Map<string, Branch>;
  files: { name: string; path: string }[];
}

/** Turns a flat list of relative paths into a sorted folder-first TreeView hierarchy and all folder values. */
export function buildFileTree(paths: readonly string[]): { items: TreeViewItem[]; folders: string[] } {
  const root: Branch = { name: "", value: "", dirs: new Map(), files: [] };
  const folders: string[] = [];
  for (const raw of paths) {
    const clean = raw.replace(/^\/+/, "");
    const parts = clean.split("/").filter(Boolean);
    if (!parts.length) continue;
    let at = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]!;
      let next = at.dirs.get(seg);
      if (!next) {
        const value = `dir:${parts.slice(0, i + 1).join("/")}`;
        next = { name: seg, value, dirs: new Map(), files: [] };
        at.dirs.set(seg, next);
        folders.push(value);
      }
      at = next;
    }
    const name = parts.at(-1)!;
    if (!at.files.some((f) => f.path === raw)) at.files.push({ name, path: raw });
  }
  const toItems = (branch: Branch): TreeViewItem[] => {
    const dirItems: TreeViewItem[] = [...branch.dirs.values()]
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((dir) => ({ value: dir.value, label: dir.name, icon: "folder", items: toItems(dir) }));
    const fileItems: TreeViewItem[] = branch.files
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({ value: f.path, label: f.name, icon: fileIconKind(f.path) }));
    return [...dirItems, ...fileItems];
  };
  return { items: toItems(root), folders: folders.toSorted() };
}
