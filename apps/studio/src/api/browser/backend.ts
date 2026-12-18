// The studio's API answered in the page, with no server: the static studio's backend. Projects live
// in a `ProjectStore` (IndexedDB, or a folder on the computer); each is bundled in the page
// (compiler.ts) and played by a player page the service worker serves from what this module
// answers (`serve`). Reading the scene, the source patches, new projects and errors run the same
// code as `reel studio` (packages/reel/src/node/studio) on virtual files (shims/), so the two never
// differ in what an edit writes. Exports run in a hidden page with WebCodecs (export.ts).
import type { ExportOptions, ExportRunner } from "./export.ts";
import { ERROR_CODES } from "../../../../../packages/reel/src/node/errors.js";
import { prepareProject, type CreateProjectRequest } from "../../../../../packages/reel/src/node/studio/create.ts";
import { resolveInspect } from "../../../../../packages/reel/src/node/studio/inspect.ts";
import { applyStudioPatch, type KeyframeOperation } from "../../../../../packages/reel/src/node/studio/keyframes.ts";
import { etagOf, StudioError, type PatchOperation } from "../../../../../packages/reel/src/node/studio/patch.ts";
import { SourceMap } from "../../../../../packages/reel/src/node/sourcemap.ts";
import { ApiError, type StudioApi } from "../client.ts";
import type { Asset, CompositionInfo, ReelProblem, StudioEvent } from "../types.ts";
import { compile, ROOT, type Build, type BuildKind, type CompileOptions } from "./compiler.ts";
import { vfs } from "./shims/vfs.ts";
import { isTextFile, safePath, type FileRecord, type ProjectRecord, type ProjectStore } from "./store.ts";
import { readZip, writeZip } from "../../lib/zip.ts";

/** What the backend loads before its first bundle or parse: the bundler, and the parser's binding. */
export interface Tools extends CompileOptions {
  /** Called once the parser can parse (shims/rolldown-utils.ts). */
  ready?: () => void;
}

export interface BrowserBackendOptions {
  store: ProjectStore;
  /** The address of the app's folder (`https://host/reel-studio/`): projects are served under `project/<id>/`. */
  base: string;
  /** Loads the bundler and the parser (once). */
  tools: () => Promise<Tools>;
  /** The page a project's player and its export page are (with `%ENTRY%` for the script). */
  pageTemplate: () => Promise<string>;
  /** Runs an export (export.ts); a test passes its own. */
  exporter?: ExportRunner;
  /** A new project's id. */
  newId?: () => string;
  now?: () => number;
}

/** A project's state in this page: its builds and the version its player shows. */
interface Live {
  version: number;
  builds: Partial<Record<BuildKind, Promise<Build>>>;
  map: SourceMap | null;
  data: string[];
  error: ReelProblem | null;
}

/** What `/project/<id>/<path>` answers. */
export interface Served {
  status: number;
  type: string;
  body: string | Blob;
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", avif: "image/avif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf",
  json: "application/json", txt: "text/plain", js: "text/javascript", ts: "text/plain", html: "text/html",
};
export const mimeOf = (path: string): string => MIME[path.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";
const kindOf = (mime: string, path: string): Asset["kind"] =>
  mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : mime.startsWith("font/") ? "font" : /\.json$/i.test(path) ? "data" : "other";

/** A studio error (the shared code's) or a reel error as the API's `ApiError`. */
function apiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof StudioError) return new ApiError(e.code, e.message, e.status, { ...e.details });
  const o = e as { code?: string; message?: string; hint?: string; file?: string; line?: number; column?: number };
  if (o && typeof o.code === "string" && o.code in ERROR_CODES) {
    return new ApiError(o.code, String(o.message), 400, {
      hint: o.hint ?? ERROR_CODES[o.code as keyof typeof ERROR_CODES],
      ...(o.file ? { file: relFile(o.file) } : {}),
      ...(o.line ? { line: o.line } : {}),
      ...(o.column ? { column: o.column } : {}),
    });
  }
  return new ApiError("internal", e instanceof Error ? e.message : String(e), 500);
}

/** A path the bundler or the shared code knows (`/project/scene.ts`) as the project's own (`scene.ts`). */
const relFile = (file: string) => (file.startsWith(`${ROOT}/`) ? file.slice(ROOT.length + 1) : file);
const absFile = (file: string) => `${ROOT}/${safePath(file)}`;

/** A problem of a build: a `bundle-failed` error with its place in the project. */
function problemOf(e: unknown): ReelProblem {
  const a = apiError(e);
  return {
    code: a.code,
    message: a.message,
    ...(typeof a.details.hint === "string" ? { hint: a.details.hint } : {}),
    ...(typeof a.details.file === "string" ? { file: a.details.file } : {}),
    ...(typeof a.details.line === "number" ? { line: a.details.line } : {}),
    ...(typeof a.details.column === "number" ? { column: a.details.column } : {}),
  };
}

export type BrowserBackend = ReturnType<typeof createBrowserBackend>;

export function createBrowserBackend(o: BrowserBackendOptions) {
  const { store } = o;
  const now = o.now ?? (() => Date.now());
  const newId = o.newId ?? (() => crypto.randomUUID().slice(0, 8));
  const live = new Map<string, Live>();
  const listeners = new Set<(e: StudioEvent) => void>();
  const emit = (e: StudioEvent) => {
    for (const l of listeners) l(e);
  };
  let tools: Promise<Tools> | null = null;
  const ready = () =>
    (tools ??= o.tools().then((t) => {
      t.ready?.();
      return t;
    }));
  // Writes and builds of a project run one at a time, in order: the next edit sees the last's file.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  const stateOf = (id: string): Live => {
    let s = live.get(id);
    if (!s) live.set(id, (s = { version: 1, builds: {}, map: null, data: [], error: null }));
    return s;
  };
  const project = async (id: string): Promise<ProjectRecord> => {
    const p = await store.get(id);
    if (!p) throw new ApiError("not-found", `no project ${id}`, 404);
    return p;
  };
  const texts = async (id: string): Promise<Map<string, string>> =>
    new Map((await store.files(id)).filter((f): f is FileRecord & { data: string } => typeof f.data === "string").map((f) => [f.path, f.data]));
  const url = (id: string) => new URL(`project/${encodeURIComponent(id)}/`, o.base).href;
  const info = (p: ProjectRecord): CompositionInfo => {
    const s = stateOf(p.id);
    return { id: p.id, name: p.name, entry: p.entry, url: url(p.id), version: s.version, error: s.error, data: s.data, problems: null };
  };

  /** Bundles a project for a page; the player's build also gives the source map and the data files. */
  const build = (p: ProjectRecord, kind: BuildKind): Promise<Build> => {
    const s = stateOf(p.id);
    const made = (async () => compile(await ready(), await texts(p.id), p.entry, kind))();
    s.builds[kind] = made;
    if (kind === "studio") {
      made.then(
        (b) => {
          if (s.builds.studio !== made) return;
          s.map = b.map ? new SourceMap(b.map) : null;
          s.data = b.data;
          s.error = null;
        },
        (e: unknown) => {
          if (s.builds.studio === made) s.error = problemOf(e);
        },
      );
    }
    made.catch(() => {});
    return made;
  };

  /** Bundles a project again after a write: a new version for its player, or its error. */
  async function rebuild(p: ProjectRecord, changedFiles: string[]): Promise<number> {
    const s = stateOf(p.id);
    s.builds = {};
    try {
      await build(p, "studio");
      s.version++;
      emit({ type: "reload", id: p.id, version: s.version, url: url(p.id) });
    } catch {
      emit({ type: "error", id: p.id, error: s.error! });
    }
    emit({ type: "files", id: p.id, files: changedFiles });
    return s.version;
  }

  const touch = async (p: ProjectRecord) => store.put({ ...p, updated: now() });

  /** Puts the project's text files in the shared code's virtual files, under `/project`. */
  const mount = async (id: string) => vfs.reset([...(await texts(id))].map(([path, text]) => [`${ROOT}/${path}`, text]));

  const api: StudioApi = {
    async compositions() {
      return (await store.list()).map(info);
    },

    async createComposition(request) {
      const created = await createFromRequest(request as CreateProjectRequest);
      return info(created);
    },

    async inspect(id, snapshot) {
      const p = await project(id);
      await ready();
      const s = stateOf(id);
      if (!s.map) await (s.builds.studio ?? build(p, "studio")).catch(() => {});
      await mount(id);
      const resolved = resolveInspect(snapshot, s.map, ROOT, `${ROOT}/${p.entry}`);
      return resolved as unknown as Awaited<ReturnType<StudioApi["inspect"]>>;
    },

    async readFile(id, path) {
      await project(id);
      const f = await store.read(id, safePath(path));
      if (!f || typeof f.data !== "string") throw new ApiError("target-not-found", `file not found: ${path}`, 404);
      return { path, text: f.data, etag: etagOf(f.data) };
    },

    writeFile: (id, path, text, etag) =>
      serial(async () => {
        const p = await project(id);
        const file = safePath(path);
        if (!isTextFile(file)) throw new ApiError("path-invalid", `not a code or data file: ${path}`, 400);
        const was = await store.read(id, file);
        if (etag) {
          const current = typeof was?.data === "string" ? etagOf(was.data) : null;
          if (current !== etag) throw new ApiError("etag-mismatch", `file changed (${path})`, 409, { currentEtag: current, expectedEtag: etag });
        }
        if (file.endsWith(".json")) {
          try {
            JSON.parse(text);
          } catch (e) {
            throw new ApiError("syntax-error", `invalid JSON: ${(e as Error).message}`, 400);
          }
        }
        await store.write(id, { path: file, data: text });
        await touch(p);
        const version = await rebuild(p, [file]);
        return { path, etag: etagOf(text), version };
      }),

    patch: (id, op, etags) =>
      serial(async () => {
        const p = await project(id);
        await ready();
        await mount(id);
        const raw = op as PatchOperation | KeyframeOperation;
        let abs: PatchOperation | KeyframeOperation;
        try {
          if ("target" in raw && raw.target) abs = { ...raw, target: { ...raw.target, file: absFile(raw.target.file) } } as typeof raw;
          else if ("file" in raw && typeof raw.file === "string") {
            const anchor = raw.op === "addNode" && raw.anchor ? { ...raw.anchor, file: absFile(raw.anchor.file) } : undefined;
            abs = { ...raw, file: absFile(raw.file), ...(anchor ? { anchor } : {}) } as typeof raw;
          } else throw new ApiError("usage", "invalid patch operation", 400);
          const result = applyStudioPatch(abs, { expectedEtag: etags.etag, expectedDataEtag: etags.dataEtag, dryRun: true });
          const file = relFile(result.file);
          let version = stateOf(id).version;
          if (result.changed) {
            await store.write(id, { path: safePath(file), data: result.text });
            await touch(p);
            version = await rebuild(p, [file]);
          }
          return {
            file,
            etag: result.etag,
            previousEtag: result.previousEtag,
            ...(result.sourceEtag ? { sourceEtag: result.sourceEtag } : {}),
            changed: result.changed,
            version,
          };
        } catch (e) {
          throw apiError(e);
        }
      }),

    async assets(id) {
      const files = await store.files(id);
      return files
        .filter((f) => f.path.startsWith("public/"))
        .map((f) => {
          const src = `/${f.path.slice("public/".length)}`;
          const mime = mimeOf(f.path);
          return { src, name: src.slice(1), kind: kindOf(mime, f.path), mime, size: typeof f.data === "string" ? f.data.length : f.data.size };
        })
        .toSorted((a, b) => a.src.localeCompare(b.src));
    },

    async upload(id, name, data, overwrite) {
      const p = await project(id);
      let path: string;
      try {
        path = safePath(`public/${name.replace(/^\/+/, "")}`);
      } catch {
        throw new ApiError("path-invalid", `invalid asset path: ${JSON.stringify(name)}`, 400);
      }
      if (path.split("/").some((s) => s.startsWith("."))) throw new ApiError("path-invalid", `invalid asset path: ${JSON.stringify(name)}`, 400);
      if (!overwrite && (await store.read(id, path))) throw new ApiError("etag-mismatch", `asset already exists: /${path.slice(7)} (pass overwrite to replace)`, 409);
      await store.write(id, { path, data });
      await touch(p);
      emit({ type: "assets", id, action: "upload" });
      const mime = data.type || mimeOf(path);
      return { src: `/${path.slice(7)}`, name: path.slice(7), kind: kindOf(mime, path), mime, size: data.size };
    },

    async mapError(id, error) {
      if (error.code === "bundle-failed") return error;
      const s = stateOf(id);
      const e = error as ReelProblem & { stack?: string; at?: string; frame?: number };
      const place = s.map?.locate(e.at) ?? s.map?.locate(e.stack);
      const code = e.code in ERROR_CODES ? e.code : "render-failed";
      const message = code === "setup-failed" || code === "pose-failed" ? e.message.split("\n")[0]! : e.message;
      return {
        code,
        message: e.frame !== undefined ? `${message} (at frame ${e.frame})` : message,
        hint: ERROR_CODES[code as keyof typeof ERROR_CODES],
        ...(place ? { file: relFile(place.file), line: place.line, column: place.column } : {}),
      };
    },

    async render(id, request) {
      const p = await project(id);
      if (!o.exporter) throw new ApiError("unsupported", "exports are not available here", 400);
      const job = await o.exporter.start(exportOptions(p), request, (change) => {
        emit({ type: change.status === "running" ? "render-progress" : "render-done", ...change } as StudioEvent);
      });
      return job;
    },

    async cancelRender(_id, jobId) {
      o.exporter?.cancel(jobId);
    },

    events(onEvent, onOpen) {
      listeners.add(onEvent);
      // Nothing to connect to: the studio is connected from the start.
      const timer = setTimeout(onOpen, 0);
      return () => {
        clearTimeout(timer);
        listeners.delete(onEvent);
      };
    },
  };

  /** What an export needs of a project: its page, and a build for it. */
  function exportOptions(p: ProjectRecord): ExportOptions {
    return {
      id: p.id,
      name: p.name,
      url: url(p.id),
      build: () => build(p, "cli"),
      save: p.folder ? (path, data) => store.write(p.id, { path: safePath(path), data }) : undefined,
    };
  }

  // ---- Projects ----

  const names = async () => new Set((await store.list()).map((p) => p.name.toLowerCase()));
  /** A name no project has yet: `name`, else `name 2`, `name 3`, ... */
  async function freeName(name: string): Promise<string> {
    const taken = await names();
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  /** Adds a project with `files`, after its code bundles (a project that does not build is not kept). */
  async function addProject(name: string, entry: string, files: FileRecord[], folder?: FileSystemDirectoryHandle): Promise<ProjectRecord> {
    const loaded = await ready();
    const text = new Map(files.filter((f): f is FileRecord & { data: string } => typeof f.data === "string").map((f) => [f.path, f.data]));
    let built: Build;
    try {
      built = await compile(loaded, text, entry, "studio");
    } catch (e) {
      throw apiError(e);
    }
    const p: ProjectRecord = { id: newId(), name, entry, created: now(), updated: now(), ...(folder ? { folder } : {}) };
    await store.put(p);
    if (!folder) for (const f of files) await store.write(p.id, f);
    const s = stateOf(p.id);
    s.builds.studio = Promise.resolve(built);
    s.map = built.map ? new SourceMap(built.map) : null;
    s.data = built.data;
    emit({ type: "compositions", id: p.id, composition: info(p) });
    return p;
  }

  async function createFromRequest(request: CreateProjectRequest): Promise<ProjectRecord> {
    await ready();
    vfs.reset([]);
    let prepared;
    try {
      // The shared maker takes a folder name; a browser project keeps the name as typed.
      prepared = prepareProject("/projects", { ...request, name: folderName(request.name) });
    } catch (e) {
      throw apiError(e);
    }
    if ((await names()).has(request.name.trim().toLowerCase())) throw new ApiError("project-exists", `a project is already called ${request.name.trim()}`, 409);
    const base = `/projects/${folderName(request.name)}/`;
    const others = prepared.files.map((f) => ({ path: f.path.slice(base.length), data: f.text }));
    return addProject(request.name.trim(), prepared.entryName, [...others, { path: prepared.entryName, data: prepared.code }]);
  }

  const projects = {
    list: () => store.list(),
    /** Whether this browser can open a folder on the computer as a project. */
    canOpenFolder: typeof globalThis.showDirectoryPicker === "function",
    async rename(id: string, name: string): Promise<void> {
      const p = await project(id);
      const next = name.trim();
      if (!next) throw new ApiError("composition-invalid", "a project needs a name", 400);
      if (next.toLowerCase() !== p.name.toLowerCase() && (await names()).has(next.toLowerCase())) throw new ApiError("project-exists", `a project is already called ${next}`, 409);
      const renamed = { ...p, name: next, updated: now() };
      await store.put(renamed);
      emit({ type: "compositions", id, composition: info(renamed) });
    },
    async remove(id: string): Promise<void> {
      await store.remove(id);
      live.delete(id);
    },
    /** The project as a zip of its folder. */
    async exportZip(id: string): Promise<{ name: string; blob: Blob }> {
      const p = await project(id);
      const files = (await store.files(id)).toSorted((a, b) => a.path.localeCompare(b.path));
      return { name: `${folderName(p.name) || "project"}.zip`, blob: await writeZip(files.map((f) => ({ path: f.path, data: f.data }))) };
    },
    /** A project from a zip of a folder: its entry is the `scene.ts(x)` nearest the top. */
    async importZip(blob: Blob, name: string): Promise<CompositionInfo> {
      const entries = await readZip(blob);
      return info(await importFiles(name, entries.map((e) => ({ path: e.path, data: e.data }))));
    },
    /** A project from files (a zip's, a download's), laid out as a folder. */
    async importFiles(name: string, files: { path: string; data: Uint8Array | string | Blob }[]): Promise<CompositionInfo> {
      return info(await importFiles(name, files));
    },
    /** Opens a folder on the computer as a project: its files are read and written there. */
    async openFolder(): Promise<CompositionInfo | null> {
      const pick = globalThis.showDirectoryPicker as ((o: object) => Promise<FileSystemDirectoryHandle>) | undefined;
      if (!pick) throw new ApiError("unsupported", "this browser cannot open folders", 400);
      let folder: FileSystemDirectoryHandle;
      try {
        folder = await pick({ mode: "readwrite", id: "reel-project" });
      } catch {
        return null;
      }
      const { folderFiles } = await import("./store.ts");
      const files = await folderFiles.all(folder);
      const entry = entryOf(files.map((f) => f.path));
      if (!entry || entry.includes("/")) throw new ApiError("composition-invalid", "the folder has no scene.ts or scene.tsx at its top", 400);
      return info(await addProject(await freeName(folder.name), entry, files, folder));
    },
    /** Makes a project of an example's files (its assets fetched from their addresses). */
    async copyExample(example: { name: string; entry: string; files: Record<string, string>; assets: { src: string; url: string }[] }): Promise<CompositionInfo> {
      const files: FileRecord[] = Object.entries(example.files).map(([path, data]) => ({ path, data }));
      for (const a of example.assets) {
        const res = await fetch(a.url);
        if (!res.ok) throw new ApiError("asset-failed", `${a.src}: ${res.status}`, 400);
        files.push({ path: safePath(`public/${a.src.replace(/^\/+/, "")}`), data: await res.blob() });
      }
      return info(await addProject(await freeName(example.name), example.entry, files));
    },
  };

  async function importFiles(name: string, raw: { path: string; data: Uint8Array | string | Blob }[]): Promise<ProjectRecord> {
    // A zip of a folder has the folder's name in front of every path: take it off.
    const paths = raw.map((f) => f.path.replace(/\\/g, "/"));
    const top = paths.length && paths.every((p) => p.includes("/")) ? paths[0]!.split("/")[0]! : null;
    const strip = top && paths.every((p) => p.startsWith(`${top}/`)) ? `${top}/` : "";
    const files: FileRecord[] = [];
    for (const [i, f] of raw.entries()) {
      let path: string;
      try {
        path = safePath(paths[i]!.slice(strip.length));
      } catch {
        continue;
      }
      if (path.split("/").some((s) => s.startsWith("."))) continue;
      const data = typeof f.data === "string" || f.data instanceof Blob ? f.data : new Blob([f.data as BlobPart], { type: mimeOf(path) });
      files.push({ path, data: isTextFile(path) ? (typeof data === "string" ? data : await data.text()) : data });
    }
    const entry = entryOf(files.map((f) => f.path));
    if (!entry) throw new ApiError("composition-invalid", "no scene.ts or scene.tsx in the project", 400);
    // An entry in a subfolder: that folder is the project.
    const dir = entry.includes("/") ? entry.slice(0, entry.lastIndexOf("/") + 1) : "";
    const own = files.filter((f) => f.path.startsWith(dir)).map((f) => ({ ...f, path: f.path.slice(dir.length) }));
    return addProject(await freeName(name.trim() || (top ?? "project")), entry.slice(dir.length), own);
  }

  /** What `/project/<id>/<path>` answers: the player and export pages, their code, and the project's public files. */
  async function serve(id: string, path: string): Promise<Served> {
    const p = await store.get(id);
    if (!p) return { status: 404, type: "text/plain", body: "no such project" };
    if (path === "" || path === "index.html" || path === "render.html") {
      const page = (await o.pageTemplate()).replace("%ENTRY%", path === "render.html" ? "./render.js" : "./app.js");
      return { status: 200, type: "text/html", body: page };
    }
    if (path === "app.js" || path === "render.js") {
      const kind: BuildKind = path === "app.js" ? "studio" : "cli";
      const s = stateOf(id);
      try {
        const b = await (s.builds[kind] ?? build(p, kind));
        return { status: 200, type: "text/javascript", body: b.code };
      } catch (e) {
        // The player shows the error: its page rejects with it, as a module that throws would.
        const problem = problemOf(e);
        const fail = `throw Object.assign(new Error(${JSON.stringify(problem.message)}), { code: "bundle-failed" });\n`;
        return { status: 200, type: "text/javascript", body: kind === "studio" ? `import { play } from "@js-stack/reel/studio-frame";\nplay(async () => { ${fail} });\n` : fail };
      }
    }
    let file: string;
    try {
      file = safePath(`public/${decodeURIComponent(path)}`);
    } catch {
      return { status: 404, type: "text/plain", body: "not found" };
    }
    const f = await store.read(id, file);
    if (!f) return { status: 404, type: "text/plain", body: "not found" };
    return { status: 200, type: mimeOf(file), body: typeof f.data === "string" ? new Blob([f.data], { type: mimeOf(file) }) : f.data };
  }

  return { api, projects, serve, ready };
}

/** A name as a folder (the shared maker's rules): letters, digits, `-` and `_`. */
export function folderName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^[-_]+|-+$/g, "")
      .slice(0, 80) || "project"
  );
}

/** The project's entry: `scene.tsx` or `scene.ts` nearest the top. */
export function entryOf(paths: readonly string[]): string | null {
  const scenes = paths.filter((p) => /(^|\/)scene\.tsx?$/.test(p) && !p.startsWith("public/"));
  return scenes.toSorted((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0] ?? null;
}

