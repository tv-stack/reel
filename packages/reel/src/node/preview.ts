// `reel preview`: the studio. A local page with a player for each composition of the project, a
// timeline (frame by frame, keys, play, loop), the JSON files a composition imports to edit, and
// the problems `reel check` finds marked on the timeline. Each composition plays in an iframe
// served by its own static server (its bundle and its public folder, as for the CLI); the studio
// page talks to it with postMessage. When a file changes the composition is bundled again and
// the studio swaps in a new iframe once it has drawn the current frame: the frame is kept, and
// the time from the save to the new frame is shown.
import { existsSync, readdirSync, readFileSync, statSync, watch, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { PageError } from "../browser/runtime.ts";
import { bundle, bundleModule } from "./bundle.ts";
import type { CheckReport } from "./check.ts";
import { ReelError, errorJson } from "./errors.js";
import { publicDirOf } from "./client.js";
import { serve, type Server } from "./server.ts";
import type { Session } from "./session.ts";
import { SourceMap } from "./sourcemap.ts";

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

/** A composition the studio shows. */
interface Entry {
  id: string;
  entry: string;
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
        name: relative(cwd, entry) || entry,
        publicDir,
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

  async function onChange(list: string[], at: number): Promise<void> {
    await Promise.all(
      entries.map(async (e) => {
        const isPublic = !!e.publicDir && list.some((f) => f.startsWith(e.publicDir! + sep));
        const isSource = list.some((f) => e.files.includes(f) || (f.startsWith(dirname(e.entry) + sep) && /\.(?:[cm]?[jt]sx?|json)$/.test(f)));
        if (!isPublic && !isSource) return;
        const hadError = !!e.error;
        const fresh = await build(e);
        if (e.error) {
          send({ type: "error", id: e.id, error: e.error });
          return;
        }
        // A changed image or font is a new version too: the page loads it again.
        if (!fresh && !isPublic && !hadError) return;
        if (!fresh) e.version++;
        send({ type: "reload", id: e.id, version: e.version, changedAt: at, url: e.server.url });
        check(e);
      }),
    );
  }

  // ---- The studio's own server ----
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><title>reel studio</title>` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
    `<body><script type="module" src="/studio.js"></script></body></html>`;

  const body = (req: IncomingMessage) =>
    new Promise<string>((ok, fail) => {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (d: string) => (data += d));
      req.on("end", () => ok(data));
      req.on("error", fail);
    });
  const reply = (res: ServerResponse, status: number, value: unknown) =>
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(value));
  const byId = (id: string | null) => entries.find((e) => e.id === id);
  /** The JSON files a composition's bundle read from its own folder: its data, to edit. */
  const dataFiles = (e: Entry) =>
    e.files.filter((f) => extname(f) === ".json" && f.startsWith(dirname(e.entry) + sep) && !f.includes(`${sep}node_modules${sep}`));
  const info = (e: Entry) => ({
    id: e.id,
    name: e.name,
    url: e.server.url,
    version: e.version,
    error: e.error,
    data: dataFiles(e).map((f) => relative(dirname(e.entry), f)),
    problems: e.problems ? { ...e.problems, entry: e.name } : null,
  });

  const server = createServer(async (req, res) => {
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
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(": reel\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
      } else if (url.pathname === "/api/data" && e) {
        // Only the JSON files the composition imports can be read or written.
        const file = resolve(dirname(e.entry), url.searchParams.get("path") ?? "");
        if (!dataFiles(e).includes(file)) return reply(res, 404, { ok: false, error: { code: "usage", message: "not a data file of this composition" } });
        if (req.method === "POST") {
          const text = await body(req);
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
        reply(res, 200, errorJson(reelErrorOf(JSON.parse(await body(req)) as PageError, e.map)));
      } else {
        res.writeHead(404).end();
      }
    } catch (err) {
      reply(res, 500, { ok: false, error: errorJson(err) });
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
      await Promise.all(entries.map((e) => e.server.close()));
      await Promise.all(checking.values());
      await session?.close();
    },
  };
}
