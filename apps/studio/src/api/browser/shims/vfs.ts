// The files the shared studio code (packages/reel/src/node/studio: the patcher, the keyframes, the
// inspector, the project maker) reads and writes when it runs in a page. The browser backend puts
// one project's text files here before a call and takes the written ones back after it; the
// `node:fs` shim reads and writes this map. Paths are absolute and POSIX (`/project/scene.ts`).
const files = new Map<string, string>();
const written = new Set<string>();

export const vfs = {
  /** Puts `entries` (path to text) in place of everything there was. */
  reset(entries: Iterable<[string, string]>): void {
    files.clear();
    written.clear();
    for (const [path, text] of entries) files.set(path, text);
  },
  read: (path: string): string | undefined => files.get(path),
  has: (path: string): boolean => files.has(path) || [...files.keys()].some((f) => f.startsWith(path.endsWith("/") ? path : `${path}/`)),
  isDir: (path: string): boolean => !files.has(path) && [...files.keys()].some((f) => f.startsWith(path.endsWith("/") ? path : `${path}/`)),
  write(path: string, text: string): void {
    files.set(path, text);
    written.add(path);
  },
  /** The files written since the last `reset`, with their text. */
  takeWritten(): [string, string][] {
    const out = [...written].map((p) => [p, files.get(p)!] as [string, string]);
    written.clear();
    return out;
  },
  list: (dir: string): string[] => {
    const prefix = dir.endsWith("/") ? dir : `${dir}/`;
    return [...new Set([...files.keys()].filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length).split("/")[0]!))];
  },
};
