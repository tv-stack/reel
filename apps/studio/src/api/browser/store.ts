// Where browser projects keep their files: IndexedDB (the default), a folder on the computer opened
// with the File System Access API (where the browser has it), or memory (tests). A project is laid out as on
// disk: its entry (`scene.ts`), the JSON files it imports, and `public/` for its images, fonts and
// sounds. Text files are kept as text, `public/` files as blobs.

export interface ProjectRecord {
  id: string;
  name: string;
  /** The entry, relative to the project: `scene.ts` or `scene.tsx`. */
  entry: string;
  created: number;
  updated: number;
  /** A folder on the computer the project's files are read from and written to. */
  folder?: FileSystemDirectoryHandle;
}

export interface FileRecord {
  /** Relative to the project, with `/`: `scene.ts`, `public/poster.jpg`. */
  path: string;
  data: string | Blob;
}

export interface ProjectStore {
  list(): Promise<ProjectRecord[]>;
  get(id: string): Promise<ProjectRecord | undefined>;
  put(project: ProjectRecord): Promise<void>;
  /** Removes the project and, unless it is a folder on the computer, its files. */
  remove(id: string): Promise<void>;
  files(id: string): Promise<FileRecord[]>;
  read(id: string, path: string): Promise<FileRecord | undefined>;
  write(id: string, file: FileRecord): Promise<void>;
  delete(id: string, path: string): Promise<void>;
}

const TEXT = /\.(?:[cm]?[jt]sx?|json|md|txt|css|html|ya?ml)$/i;
/** Whether a project file is kept as text: code and data outside `public/`. */
export const isTextFile = (path: string): boolean => !path.startsWith("public/") && TEXT.test(path);

/** Folders a project on the computer never shows: what tools make. */
const SKIP = new Set(["node_modules", ".git", ".reel", "out", "dist", ".DS_Store"]);
/** The most files and bytes read from a folder: a project, not a whole drive. */
export const FOLDER_LIMITS = { files: 2000, bytes: 512 * 1024 * 1024 };

/** A project path that stays inside its project: no `..`, no absolute path, no empty part. */
export function safePath(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter((p) => p !== "" && p !== ".");
  if (!parts.length || parts.some((p) => p === ".." || SKIP.has(p))) throw new Error(`not a project file: ${path}`);
  return parts.join("/");
}

// ---- Folders on the computer ----

async function folderAt(root: FileSystemDirectoryHandle, parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
  return dir;
}

async function* walk(dir: FileSystemDirectoryHandle, prefix = ""): AsyncGenerator<{ path: string; handle: FileSystemFileHandle }> {
  for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    if (handle.kind === "directory") yield* walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`);
    else yield { path: `${prefix}${name}`, handle: handle as FileSystemFileHandle };
  }
}

const recordOf = async (path: string, file: File): Promise<FileRecord> => ({ path, data: isTextFile(path) ? await file.text() : file });

export const folderFiles = {
  async all(root: FileSystemDirectoryHandle): Promise<FileRecord[]> {
    const out: FileRecord[] = [];
    let bytes = 0;
    for await (const { path, handle } of walk(root)) {
      const file = await handle.getFile();
      bytes += file.size;
      if (out.length >= FOLDER_LIMITS.files || bytes > FOLDER_LIMITS.bytes) throw new Error("the folder is too big for a project");
      out.push(await recordOf(path, file));
    }
    return out;
  },
  async read(root: FileSystemDirectoryHandle, path: string): Promise<FileRecord | undefined> {
    const parts = safePath(path).split("/");
    try {
      const dir = await folderAt(root, parts.slice(0, -1), false);
      return await recordOf(path, await (await dir.getFileHandle(parts.at(-1)!)).getFile());
    } catch {
      return undefined;
    }
  },
  async write(root: FileSystemDirectoryHandle, file: FileRecord): Promise<void> {
    const parts = safePath(file.path).split("/");
    const dir = await folderAt(root, parts.slice(0, -1), true);
    const writable = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
    await writable.write(file.data);
    await writable.close();
  },
  async delete(root: FileSystemDirectoryHandle, path: string): Promise<void> {
    const parts = safePath(path).split("/");
    const dir = await folderAt(root, parts.slice(0, -1), false);
    await dir.removeEntry(parts.at(-1)!);
  },
};

/** Asks again for the right to write a folder opened on an earlier visit; false when it is refused. */
export async function grantFolder(folder: FileSystemDirectoryHandle): Promise<boolean> {
  const h = folder as FileSystemDirectoryHandle & {
    queryPermission?(o: object): Promise<PermissionState>;
    requestPermission?(o: object): Promise<PermissionState>;
  };
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: "readwrite" })) === "granted") return true;
  return (await h.requestPermission?.({ mode: "readwrite" })) === "granted";
}

// ---- Memory ----

/** A store in memory: the tests', and the fallback when the page cannot open IndexedDB. */
export function memoryStore(): ProjectStore {
  const projects = new Map<string, ProjectRecord>();
  const files = new Map<string, Map<string, FileRecord>>();
  const own = (id: string) => {
    let m = files.get(id);
    if (!m) files.set(id, (m = new Map()));
    return m;
  };
  return {
    list: async () => [...projects.values()].map((p) => ({ ...p })),
    get: async (id) => (projects.has(id) ? { ...projects.get(id)! } : undefined),
    put: async (p) => void projects.set(p.id, { ...p }),
    remove: async (id) => {
      projects.delete(id);
      files.delete(id);
    },
    files: async (id) => {
      const p = projects.get(id);
      return p?.folder ? folderFiles.all(p.folder) : [...own(id).values()];
    },
    read: async (id, path) => {
      const p = projects.get(id);
      return p?.folder ? folderFiles.read(p.folder, path) : own(id).get(path);
    },
    write: async (id, file) => {
      const p = projects.get(id);
      if (p?.folder) return folderFiles.write(p.folder, file);
      own(id).set(file.path, { ...file });
    },
    delete: async (id, path) => {
      const p = projects.get(id);
      if (p?.folder) return folderFiles.delete(p.folder, path);
      own(id).delete(path);
    },
  };
}

// ---- IndexedDB ----

const DB = "reel-studio";
const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.addEventListener("success", () => resolve(req.result));
    req.addEventListener("error", () => reject(req.error));
  });

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  const req = factory.open(DB, 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    db.createObjectStore("projects", { keyPath: "id" });
    const files = db.createObjectStore("files", { keyPath: ["project", "path"] });
    files.createIndex("project", "project");
  };
  return done(req);
}

/** The store in IndexedDB: projects, and the files of those that are not folders on the computer. */
export async function indexedDbStore(factory: IDBFactory = indexedDB): Promise<ProjectStore> {
  const db = await openDb(factory);
  const tx = (stores: string[], mode: IDBTransactionMode = "readonly") => db.transaction(stores, mode);
  const project = async (id: string) => (await done(tx(["projects"]).objectStore("projects").get(id))) as ProjectRecord | undefined;
  type Row = { project: string; path: string; data: string | Blob };
  return {
    list: async () => ((await done(tx(["projects"]).objectStore("projects").getAll())) as ProjectRecord[]).toSorted((a, b) => b.updated - a.updated),
    get: project,
    put: async (p) => void (await done(tx(["projects"], "readwrite").objectStore("projects").put(p))),
    async remove(id) {
      const t = tx(["projects", "files"], "readwrite");
      t.objectStore("projects").delete(id);
      const keys = await done(t.objectStore("files").index("project").getAllKeys(id));
      for (const k of keys) t.objectStore("files").delete(k);
      await new Promise<void>((resolve, reject) => {
        t.addEventListener("complete", () => resolve());
        t.addEventListener("error", () => reject(t.error));
      });
    },
    async files(id) {
      const p = await project(id);
      if (p?.folder) return folderFiles.all(p.folder);
      const rows = (await done(tx(["files"]).objectStore("files").index("project").getAll(id))) as Row[];
      return rows.map((r) => ({ path: r.path, data: r.data }));
    },
    async read(id, path) {
      const p = await project(id);
      if (p?.folder) return folderFiles.read(p.folder, path);
      const row = (await done(tx(["files"]).objectStore("files").get([id, path]))) as Row | undefined;
      return row && { path: row.path, data: row.data };
    },
    async write(id, file) {
      const p = await project(id);
      if (p?.folder) return folderFiles.write(p.folder, file);
      await done(tx(["files"], "readwrite").objectStore("files").put({ project: id, path: file.path, data: file.data } satisfies Row));
    },
    async delete(id, path) {
      const p = await project(id);
      if (p?.folder) return folderFiles.delete(p.folder, path);
      await done(tx(["files"], "readwrite").objectStore("files").delete([id, path]));
    },
  };
}
