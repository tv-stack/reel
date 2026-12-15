// `reel preview` / `reel studio`: the studio backend. Serves a local player for each composition
// of the project, hot-reloads on save, runs `reel check` in the background, and exposes Studio
// APIs for scene inspection, source file read/write with etag + watcher suppression, safe AST
// patching, public/ asset listing & upload, and async video/still/sheet export with SSE progress.
import { existsSync, readdirSync, readFileSync, statSync, watch, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { PageError } from "../browser/runtime.ts";
import type { SceneSnapshot } from "../studio/protocol.ts";
import { bundle, bundleModule } from "./bundle.ts";
import type { CheckReport } from "./check.ts";
import { ReelError, errorJson } from "./errors.js";
import { publicDirOf } from "./client.js";
import { serve, type Server } from "./server.ts";
import type { Session } from "./session.ts";
import { SourceMap } from "./sourcemap.ts";
import { listAssets, uploadAsset } from "./studio/assets.ts";
import { ExportManager, type RenderJobRequest } from "./studio/export.ts";
import { resolveInspect, resolveStack } from "./studio/inspect.ts";
import { applyPatch, etagOf, StudioError, type PatchOperation } from "./studio/patch.ts";

export interface PreviewOptions {
  /** Composition files, or folders to look in (default the current folder). */
  paths: string[];
  /** Port of the studio (0: any free one). */
  port: number;
  cacheDir: string;
  /** `--public` for every composition (default each entry's own public folder). */
  publicFlag?: string;
  /** Runs `reel check` after each change and marks the problems on the timeline. Default true. */
  check: boolean;
  executablePath?: string;
}

/** A composition the studio serves. */
interface Entry {
  id: string;
  entry: string;
  projectRoot: string;
  /** Its path from the working folder. */
  name: string;
  publicDir: string | null;
  server: Server;
  version: number;
  hash: string;
  map: SourceMap | null;
  /** The files its bundle read. */
  files: string[];
  /** The bundle failed: the error, until a build works again. */
  error: object | null;
  problems: CheckReport | null;
}

export interface Preview {
  url: string;
  compositions: { id: string; name: string }[];
  close(): Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));
const SKIP_DIRS = new Set(["node_modules", "out", ".reel", ".git", "public", "dist", ".stack"]);
const EDITABLE_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"]);
const FORBIDDEN_SEGMENT = /(^|[\\/])(node_modules|\.git|\.reel|\.stack)([\\/]|$)/;
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type",
};

/** The composition files under `paths`: a file named, or the files in a folder that define one. */
export function findCompositions(paths: string[]): string[] {
  const found: string[] = [];
  const looksLike = (file: string) => {
    const code = readFileSync(file, "utf8");
    return /export\s+default/.test(code) && /\bdefine(?:Solid|React)?Composition\s*\(/.test(code);
  };
  const walk = (dir: string, depth: number) => {
    for (const name of readdirSync(dir).toSorted()) {
      const file = join(dir, name);
      const st = statSync(file);
      if (st.isDirectory()) {
        if (depth < 4 && !SKIP_DIRS.has(name) && !name.startsWith(".")) walk(file, depth + 1);
      } else if (/\.(?:[cm]?[jt]sx?)$/.test(name) && !name.endsWith(".d.ts") && looksLike(file)) found.push(file);
    }
  };
  for (const p of paths.length ? paths : ["."]) {
    const abs = resolve(p);
    if (!existsSync(abs)) throw new ReelError("entry-not-found", `${p} not found`, { file: abs });
    if (statSync(abs).isDirectory()) walk(abs, 0);
    else found.push(abs);
  }
  return [...new Set(found)];
}

/** Starts the studio. Resolves once its server listens. */
export async function startPreview(o: PreviewOptions): Promise<Preview> {
  const files = findCompositions(o.paths);
  if (!files.length) {
    throw new ReelError("entry-not-found", `no composition found in ${o.paths.join(", ") || "."}`, {
      hint: "Name a file (reel preview scene.ts), or run it in a folder with a file whose default export is defineComposition(...).",
    });
  }
  const cwd = process.cwd();
  const entries: Entry[] = await Promise.all(
    files.map(async (entry, i) => {
      const publicDir = publicDirOf(entry, o.publicFlag);
      const e: Entry = {
        id: String(i),
        entry,
        projectRoot: dirname(entry),
        name: relative(cwd, entry) || entry,
        publicDir: publicDir ? resolve(publicDir) : null,
        server: await serve("", publicDir ? resolve(publicDir) : null, o.cacheDir),
        version: 0,
        hash: "",
        map: null,
        files: [entry],
        error: null,
        problems: null,
      };
      await build(e);
      return e;
    }),
  );
  const ui = await bundleModule(join(here, "../studio/ui.ts"), join(here, "../studio"));

  // ---- Events to the studio page (server-sent events) ----
  const clients = new Set<ServerResponse>();
  const send = (event: object) => {
    const line = `data: ${JSON.stringify(event)}\n\n`;
    for (const c of clients) c.write(line);
  };

  const exporter = new ExportManager({
    cacheDir: o.cacheDir,
    executablePath: o.executablePath,
    emit: send,
  });

  // Tracks studio-originated disk writes so OS watcher echoes do not trigger a second reload.
  const selfWrites = new Map<string, { etag: string; until: number }>();
  function writeManagedFile(abs: string, text: string): string {
    const nextEtag = etagOf(text);
    selfWrites.set(abs, { etag: nextEtag, until: Date.now() + 2500 });
    writeFileSync(abs, text, "utf8");
    return nextEtag;
  }
  function isSelfWriteEcho(file: string): boolean {
    const now = Date.now();
    for (const [k, v] of selfWrites) if (v.until < now) selfWrites.delete(k);
    const rec = selfWrites.get(file);
    if (!rec) return false;
    if (!existsSync(file)) return false;
    try {
      const current = etagOf(readFileSync(file, "utf8"));
      return current === rec.etag;
    } catch {
      return false;
    }
  }

  /** Bundles a composition again; true when its code changed. */
  async function build(e: Entry): Promise<boolean> {
    try {
      const b = await bundle(e.entry, o.cacheDir, "studio");
      e.files = b.files;
      e.error = null;
      if (b.code === e.hash) return false;
      e.hash = b.code;
      e.map = b.map ? new SourceMap(b.map) : null;
      e.server.setCode(b.code);
      e.version++;
      return true;
    } catch (err) {
      e.error = errorJson(err);
      // The last version that built keeps playing; the studio shows the error over it.
      return false;
    }
  }

  /** Rebuilds `e` after a file edit and broadcasts either `reload` or `error`. */
  async function rebuildAndNotify(e: Entry, at: number, forceBump = false): Promise<void> {
    const hadError = !!e.error;
    const fresh = await build(e);
    if (e.error) {
      send({ type: "error", id: e.id, error: e.error });
      return;
    }
    if (!fresh && !forceBump && !hadError) return;
    if (!fresh) e.version++;
    send({ type: "reload", id: e.id, version: e.version, changedAt: at, url: e.server.url });
    check(e);
  }

  // ---- reel check, after each change ----
  let session: Session | null = null;
  const checking = new Map<string, Promise<void>>();
  const again = new Set<string>();
  function check(e: Entry): void {
    if (!o.check) return;
    if (checking.has(e.id)) {
      again.add(e.id);
      return;
    }
    const run = (async () => {
      const { launch } = await import("./session.ts");
      const { runCheck } = await import("./check.ts");
      session ??= launch({ cacheDir: o.cacheDir, executablePath: o.executablePath });
      const s = session;
      const version = e.version;
      const open = async () => {
        const project = await s.open(e.entry, e.publicDir);
        await project.refresh();
        return project;
      };
      const report = await runCheck(open, e.entry, e.publicDir, {}, {});
      e.problems = report;
      send({ type: "problems", id: e.id, version, report: { ...report, entry: e.name } });
    })()
      .catch((err: unknown) => send({ type: "problems", id: e.id, error: errorJson(err) }))
      .finally(() => {
        checking.delete(e.id);
        if (again.delete(e.id)) check(e);
      });
    checking.set(e.id, run);
  }
  for (const e of entries) check(e);

  // ---- Watching: a change rebuilds the compositions it touches ----
  const roots = [...new Set(entries.flatMap((e) => [dirname(e.entry), e.publicDir].filter((d): d is string => !!d)))];
  const top = roots.filter((d, i) => !roots.some((x, j) => j !== i && d.startsWith(x + sep)));
  let changedAt = 0;
  const changed = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let rebuilding = Promise.resolve();
  const watchers = top.map((root) =>
    watch(root, { recursive: true }, (_event, name) => {
      const file = join(root, String(name ?? ""));
      if (/(^|[\\/])(out|\.reel|node_modules|\.git)([\\/]|$)/.test(relative(root, file))) return;
      changedAt ||= Date.now();
      changed.add(file);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const at = changedAt;
        const list = [...changed];
        changedAt = 0;
        changed.clear();
        rebuilding = rebuilding.then(() => onChange(list, at));
      }, 20);
    }),
  );

  async function onChange(rawList: string[], at: number): Promise<void> {
    const list = rawList.filter((f) => !isSelfWriteEcho(f));
    if (!list.length) return;
    await Promise.all(
      entries.map(async (e) => {
        const isPublic = !!e.publicDir && list.some((f) => f.startsWith(e.publicDir! + sep));
        const isSource = list.some((f) => e.files.includes(f) || (f.startsWith(dirname(e.entry) + sep) && /\.(?:[cm]?[jt]sx?|json)$/.test(f)));
        if (!isPublic && !isSource) return;
        await rebuildAndNotify(e, at, isPublic);
      }),
    );
  }

  // ---- Request helpers ----
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><title>reel studio</title>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body><script type="module" src="/studio.js"></script></body></html>`;

  const bodyText = (req: IncomingMessage) =>
    new Promise<string>((ok, fail) => {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (d: string) => (data += d));
      req.on("end", () => ok(data));
      req.on("error", fail);
    });
  const bodyBuffer = (req: IncomingMessage) =>
    new Promise<Buffer>((ok, fail) => {
      const parts: Buffer[] = [];
      req.on("data", (d: Buffer) => parts.push(d));
      req.on("end", () => ok(Buffer.concat(parts)));
      req.on("error", fail);
    });
  const reply = (res: ServerResponse, status: number, value: unknown) =>
    res
      .writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...CORS_HEADERS })
      .end(JSON.stringify(value));
  const byId = (id: string | null) => entries.find((e) => e.id === id);

  /** Resolves an editable source/JSON file strictly inside the composition's project root. */
  const resolveProjectFile = (e: Entry, requested: string | null): string => {
    const relPath = requested?.trim() ? requested.trim() : relative(e.projectRoot, e.entry);
    const abs = resolve(e.projectRoot, relPath);
    if (abs !== e.projectRoot && !abs.startsWith(e.projectRoot + sep)) {
      throw new StudioError("path-invalid", `path escapes project root: ${relPath}`, 403);
    }
    const relFromRoot = relative(e.projectRoot, abs);
    if (FORBIDDEN_SEGMENT.test(relFromRoot)) {
      throw new StudioError("path-invalid", `path is not editable: ${relFromRoot}`, 403);
    }
    if (!EDITABLE_EXT.has(extname(abs).toLowerCase())) {
      throw new StudioError("path-invalid", `unsupported file type: ${extname(abs) || relFromRoot}`, 400);
    }
    return abs;
  };

  /** Runs a live browser inspect against `e.server.url` when requested without a client snapshot. */
  async function liveInspect(e: Entry, frame: number): Promise<SceneSnapshot> {
    const { findChrome, launchChrome } = await import("./cdp.ts");
    const browser = await launchChrome(findChrome(o.executablePath));
    try {
      const page = await browser.newPage();
      await page.navigate(e.server.url);
      const result = await page.evaluate<{ snapshot?: SceneSnapshot; error?: string }>(`
        new Promise((resolve) => {
          const t0 = performance.now();
          const wait = () => {
            if (window.__reelPlayer) {
              window.__reelPlayer.inspect(${JSON.stringify(frame)}).then(
                (snapshot) => resolve({ snapshot }),
                (err) => resolve({ error: err && err.message ? err.message : String(err) }),
              );
            } else if (window.__reelError) {
              resolve({ error: window.__reelError.message });
            } else if (performance.now() - t0 > 30000) {
              resolve({ error: "player did not start within 30 s" });
            } else {
              setTimeout(wait, 10);
            }
          };
          wait();
        })`);
      if (result.error || !result.snapshot) {
        throw new ReelError("render-failed", result.error ?? "inspect failed");
      }
      return result.snapshot;
    } finally {
      await browser.close();
    }
  }

  /** The JSON files a composition's bundle read from its own folder: its data, to edit. */
  const dataFiles = (e: Entry) =>
    e.files.filter((f) => extname(f) === ".json" && f.startsWith(dirname(e.entry) + sep) && !f.includes(`${sep}node_modules${sep}`));
  const info = (e: Entry) => ({
    id: e.id,
    name: e.name,
    entry: relative(e.projectRoot, e.entry),
    url: e.server.url,
    version: e.version,
    error: e.error,
    data: dataFiles(e).map((f) => relative(dirname(e.entry), f)),
    problems: e.problems ? { ...e.problems, entry: e.name } : null,
  });

  const server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS_HEADERS).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://x");
    const e = byId(url.searchParams.get("id"));
    try {
      if (url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html" }).end(html);
      } else if (url.pathname === "/studio.js") {
        res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(ui.code);
      } else if (url.pathname === "/api/compositions") {
        reply(res, 200, entries.map(info));
      } else if (url.pathname === "/events") {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
          connection: "keep-alive",
          ...CORS_HEADERS,
        });
        res.write(": reel\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
      } else if (url.pathname === "/api/data" && e) {
        // Only the JSON files the composition imports can be read or written.
        const file = resolve(dirname(e.entry), url.searchParams.get("path") ?? "");
        if (!dataFiles(e).includes(file)) return reply(res, 404, { ok: false, error: { code: "usage", message: "not a data file of this composition" } });
        if (req.method === "POST") {
          const text = await bodyText(req);
          try {
            JSON.parse(text);
          } catch (err) {
            return reply(res, 400, { ok: false, error: { code: "usage", message: `not JSON: ${(err as Error).message}` } });
          }
          writeFileSync(file, text);
          return reply(res, 200, { ok: true });
        }
        reply(res, 200, { ok: true, text: readFileSync(file, "utf8") });
      } else if (url.pathname === "/api/error" && e && req.method === "POST") {
        // A page error from the player, with its stack mapped to the source line.
        const { reelErrorOf } = await import("./session.ts");
        reply(res, 200, errorJson(reelErrorOf(JSON.parse(await bodyText(req)) as PageError, e.map)));
      } else if (url.pathname === "/api/inspect" && e && req.method === "POST") {
        const raw = await bodyText(req);
        const payload = (raw.trim() ? JSON.parse(raw) : {}) as {
          snapshot?: SceneSnapshot;
          nodes?: SceneSnapshot["nodes"];
          frame?: number;
          config?: SceneSnapshot["config"];
          audioTracks?: SceneSnapshot["audioTracks"];
          at?: string;
          live?: boolean;
        };
        if (typeof payload.at === "string" && !payload.snapshot && !payload.nodes) {
          const trace = resolveStack(payload.at, e.map);
          return reply(res, 200, {
            ok: true,
            trace: trace.map((t) => ({ file: relative(e.projectRoot, t.file) || t.file, absFile: t.file, line: t.line, column: t.column })),
          });
        }
        let snapshot: SceneSnapshot | null = null;
        if (payload.snapshot) snapshot = payload.snapshot;
        else if (Array.isArray(payload.nodes)) {
          snapshot = {
            frame: payload.frame ?? 0,
            config: payload.config ?? { width: 0, height: 0, fps: 30, durationInFrames: 1 },
            nodes: payload.nodes,
            audioTracks: payload.audioTracks ?? [],
          };
        } else if (payload.live) {
          snapshot = await liveInspect(e, payload.frame ?? 0);
        } else {
          return reply(res, 400, {
            ok: false,
            error: { code: "usage", message: "provide a SceneSnapshot ({ snapshot } or { nodes }), { at }, or { live: true, frame }" },
          });
        }
        const resolved = resolveInspect(snapshot, e.map, e.projectRoot);
        reply(res, 200, { ok: true, ...resolved });
      } else if (url.pathname === "/api/file" && e) {
        const abs = resolveProjectFile(e, url.searchParams.get("path"));
        const relPath = relative(e.projectRoot, abs);
        if (req.method === "GET") {
          if (!existsSync(abs)) {
            return reply(res, 404, { ok: false, error: { code: "target-not-found", message: `file not found: ${relPath}` } });
          }
          const text = readFileSync(abs, "utf8");
          return reply(res, 200, { ok: true, path: relPath, text, etag: etagOf(text) });
        }
        if (req.method === "POST") {
          const payload = JSON.parse(await bodyText(req)) as { text?: unknown; etag?: string; suppressReload?: boolean };
          if (typeof payload.text !== "string") {
            return reply(res, 400, { ok: false, error: { code: "usage", message: "body must contain string `text`" } });
          }
          if (payload.etag && existsSync(abs)) {
            const currentEtag = etagOf(readFileSync(abs, "utf8"));
            if (currentEtag !== payload.etag) {
              return reply(res, 409, {
                ok: false,
                error: { code: "etag-mismatch", message: `file changed on disk (${relPath})`, currentEtag, expectedEtag: payload.etag },
              });
            }
          }
          if (extname(abs).toLowerCase() === ".json") {
            try {
              JSON.parse(payload.text);
            } catch (err) {
              return reply(res, 400, { ok: false, error: { code: "syntax-error", message: `invalid JSON: ${(err as Error).message}` } });
            }
          }
          const nextEtag = writeManagedFile(abs, payload.text);
          if (!payload.suppressReload) await rebuildAndNotify(e, Date.now());
          return reply(res, 200, { ok: true, path: relPath, etag: nextEtag, version: e.version });
        }
        res.writeHead(405, CORS_HEADERS).end();
      } else if (url.pathname === "/api/patch" && e && req.method === "POST") {
        const raw = JSON.parse(await bodyText(req)) as Record<string, unknown>;
        const expectedEtag = typeof raw.etag === "string" ? raw.etag : undefined;
        const suppressReload = raw.suppressReload === true;
        const opInput = (raw.patch && typeof raw.patch === "object" ? raw.patch : raw) as PatchOperation;
        // Resolve relative file paths against projectRoot and validate boundaries before touching disk.
        let op: PatchOperation;
        if ("target" in opInput && opInput.target) {
          const absTarget = resolveProjectFile(e, opInput.target.file);
          op = { ...opInput, target: { ...opInput.target, file: absTarget } } as PatchOperation;
        } else if ("file" in opInput && typeof opInput.file === "string") {
          const absFile = resolveProjectFile(e, opInput.file);
          const anchor =
            opInput.op === "addNode" && opInput.anchor
              ? { ...opInput.anchor, file: resolveProjectFile(e, opInput.anchor.file) }
              : undefined;
          op = { ...opInput, file: absFile, ...(anchor ? { anchor } : {}) } as PatchOperation;
        } else {
          return reply(res, 400, { ok: false, error: { code: "usage", message: "invalid patch operation" } });
        }
        const result = applyPatch(op, { expectedEtag, dryRun: true });
        // Ensure the actual written file (which may be an imported JSON data file) is also inside projectRoot.
        const safeOut = resolveProjectFile(e, relative(e.projectRoot, result.file));
        if (result.changed) {
          writeManagedFile(safeOut, result.text);
          if (!suppressReload) await rebuildAndNotify(e, Date.now());
        }
        reply(res, 200, {
          ok: true,
          file: relative(e.projectRoot, safeOut),
          etag: result.etag,
          previousEtag: result.previousEtag,
          changed: result.changed,
          version: e.version,
        });
      } else if (url.pathname === "/api/assets" && e) {
        if (req.method === "GET") {
          return reply(res, 200, {
            ok: true,
            publicDir: e.publicDir ? relative(e.projectRoot, e.publicDir) : null,
            assets: listAssets(e.publicDir),
          });
        }
        if (req.method === "POST") {
          if (!e.publicDir) {
            e.publicDir = resolve(dirname(e.entry), "public");
            e.server.setPublicDir(e.publicDir);
          }
          const ct = req.headers["content-type"] ?? "";
          let name = url.searchParams.get("name") ?? url.searchParams.get("path") ?? "";
          let overwrite = url.searchParams.get("overwrite") === "1" || url.searchParams.get("overwrite") === "true";
          let data: Buffer;
          if (ct.includes("application/json")) {
            const payload = JSON.parse(await bodyText(req)) as { name?: string; path?: string; dataBase64?: string; overwrite?: boolean };
            name = payload.name ?? payload.path ?? name;
            overwrite = payload.overwrite === true || overwrite;
            if (typeof payload.dataBase64 !== "string") {
              return reply(res, 400, { ok: false, error: { code: "usage", message: "JSON upload requires `dataBase64`" } });
            }
            data = Buffer.from(payload.dataBase64, "base64");
          } else {
            data = await bodyBuffer(req);
          }
          const asset = uploadAsset(e.publicDir, name, data, { overwrite });
          send({ type: "assets", id: e.id, action: "uploaded", asset });
          return reply(res, 201, { ok: true, asset });
        }
        res.writeHead(405, CORS_HEADERS).end();
      } else if (url.pathname === "/api/render" && e) {
        if (req.method === "GET") {
          const jobId = url.searchParams.get("jobId");
          if (jobId) {
            const job = exporter.get(jobId);
            if (!job || job.id !== e.id) {
              return reply(res, 404, { ok: false, error: { code: "target-not-found", message: `render job not found: ${jobId}` } });
            }
            return reply(res, 200, { ok: true, job });
          }
          return reply(res, 200, { ok: true, jobs: exporter.list(e.id) });
        }
        if (req.method === "POST") {
          const raw = await bodyText(req);
          const payload = (raw.trim() ? JSON.parse(raw) : {}) as RenderJobRequest;
          const job = exporter.start(
            { id: e.id, entry: e.entry, name: e.name, publicDir: e.publicDir, projectRoot: e.projectRoot },
            payload,
          );
          return reply(res, 202, { ok: true, ...job });
        }
        if (req.method === "DELETE") {
          const jobId = url.searchParams.get("jobId") ?? undefined;
          const cancelled = await exporter.cancel(e.id, jobId);
          return reply(res, 200, { ok: true, cancelled });
        }
        res.writeHead(405, CORS_HEADERS).end();
      } else {
        res.writeHead(404, CORS_HEADERS).end();
      }
    } catch (err) {
      if (err instanceof StudioError) {
        reply(res, err.status, { ok: false, error: { code: err.code, message: err.message, ...err.details } });
      } else if (err instanceof SyntaxError) {
        reply(res, 400, { ok: false, error: { code: "usage", message: err.message } });
      } else if (err instanceof ReelError && err.code === "usage") {
        reply(res, 400, { ok: false, error: errorJson(err) });
      } else {
        reply(res, 500, { ok: false, error: errorJson(err) });
      }
    }
  });
  await new Promise<void>((ok, fail) => {
    server.once("error", (err: NodeJS.ErrnoException) =>
      fail(err.code === "EADDRINUSE" ? new ReelError("usage", `port ${o.port} is in use (--port another)`) : err),
    );
    server.listen(o.port, "127.0.0.1", ok);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    compositions: entries.map((e) => ({ id: e.id, name: e.name })),
    async close() {
      clearTimeout(timer);
      for (const w of watchers) w.close();
      for (const c of clients) c.end();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
      await exporter.close();
      await Promise.all(entries.map((e) => e.server.close()));
      await Promise.all(checking.values());
      await session?.close();
    },
  };
}
