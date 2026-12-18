// Builds the studio as a static site that needs no server (`pnpm build:studio:static`): the app,
// and for each composition its player page, its files, its public assets and the place in the
// source of each of its nodes. Those are read once from a `reel studio` this script runs, with a
// headless Chrome that opens each player and asks it for its scene. The app then answers its API
// from `compositions.json` in memory (apps/studio/src/api/static.ts) where a browser cannot run
// projects, and runs them in the page where it can (apps/studio/src/api/browser): for that it also
// gets `runtime/` (reel, the renderer, Solid and React built once, which every project's page loads
// through an import map), `runtime/page.html` (a project's page) and `sw.js` (the service worker).
//
//   node apps/studio/scripts/static.ts [--base /reel-studio/] [--out apps/studio/dist-static] [paths...]
//
// Paths default to the examples and the benchmark scenes. A composition whose assets are missing
// (the examples' generated media, the benchmark's photos) or whose player fails is left out.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { minifySync } from "vite";
import { rolldown } from "rolldown";
import { pageInputOptions } from "../../../packages/reel/src/node/bundle.ts";
import { FRAME_MODULE, PAGE_MODULES, RUNTIME_MODULE } from "../../../packages/reel/src/shared/modules.ts";
import { findChrome, launchChrome } from "../../../packages/reel/src/node/cdp.ts";
import type { Asset, CheckReport, CompositionInfo, FileText, NodeSource, Scene, SceneNode, SceneSnapshot } from "../src/api/types.ts";
import { stackKey, type StaticComposition, type StaticManifest } from "../src/api/manifest.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const at = args.indexOf(name);
  if (at < 0) return fallback;
  const [value] = args.splice(at, 2).slice(1);
  return value ?? fallback;
};
const base = option("--base", "/reel-studio/");
const out = resolve(repo, option("--out", "apps/studio/dist-static"));
const paths = args.length ? args : ["examples", "bench/reel/scenes"];
/** Assets that are not there: such a composition would show a broken picture. */
const MISSING = new Set(["asset-failed", "asset-missing"]);
const log = (line: string) => process.stdout.write(`${line}\n`);

/**
 * A composition's player, as the server serves it but for a site under a path: an asset the
 * composition names from the root (`/poster.jpg`) is read from the player's own folder, and blurs
 * are made in the page (there is no server to keep them).
 */
const playerPage =
  `<!doctype html><html><head><meta charset="utf-8"><script>` +
  `addEventListener("error", (e) => { const x = e.error; if (!window.__reel && !window.__reelError) window.__reelError = ` +
  `{ code: /^composition: /.test(x && x.message) ? "composition-invalid" : "setup-failed", message: String(x && x.message || e.message), stack: x && x.stack }; });` +
  `(() => { const base = new URL("./", location.href).href;` +
  ` const fix = (u) => (typeof u === "string" && u[0] === "/" && u[1] !== "/" ? base + u.slice(1) : u);` +
  ` const f = window.fetch.bind(window); window.fetch = (i, o) => f(fix(i), o);` +
  ` const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");` +
  ` Object.defineProperty(HTMLImageElement.prototype, "src", { ...d, set(v) { d.set.call(this, fix(v)); } });` +
  ` const F = window.FontFace; window.FontFace = function (n, s, o) { return new F(n, typeof s === "string" ? s.replace(/url\\((["']?)\\/(?!\\/)/g, (m, q) => "url(" + q + base) : s, o); };` +
  ` window.FontFace.prototype = F.prototype; })();` +
  `</script></head><body><script type="module" src="./app.js"></script></body></html>`;

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".mp4": "video/mp4" };

/** Serves the site being built, so each player is opened as it will be published. */
/**
 * The installed app's shell, which the service worker keeps at install so the studio opens offline:
 * its page, manifest, icons, fonts, scripts and styles, the presets' pictures, the examples' list
 * and the page modules every project loads (`runtime/`). The WASM compiler and the examples' players
 * are kept when first used. `shell.json` names them, and `sw.js` gets the build's hash, so a new
 * build is installed with a cache of its own.
 */
function writeShell(): void {
  const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(dir, e.name)) : [join(dir, e.name)]));
  const files = all(out)
    .map((f) => relative(out, f).split(sep).join("/"))
    .filter((f) => !/^(players|project)\//.test(f) && !/\.(wasm|map)$/.test(f) && f !== "sw.js" && f !== "shell.json")
    .toSorted();
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
  const version = hash.digest("hex").slice(0, 12);
  writeFileSync(join(out, "shell.json"), JSON.stringify({ version, files }));
  const worker = join(out, "sw.js");
  writeFileSync(worker, readFileSync(worker, "utf8").replace("__SHELL_VERSION__", version));
  log(`shell: ${files.length} files, version ${version}`);
}

async function serveOut(): Promise<{ url: string; close(): void }> {
  const http = createHttpServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    let file = normalize(join(out, path));
    if (file !== out && !file.startsWith(out + sep)) return void res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${(http.address() as { port: number }).port}/`, close: () => http.close() };
}

/** Paths of this machine never go into the site: they become paths from the repository's root. */
const scrub = (text: string) => text.split(`${repo}/`).join("/");

const freePort = () =>
  new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });

const run = (command: string, argv: string[], env: Record<string, string> = {}) =>
  new Promise<void>((ok, fail) => {
    const child = spawn(command, argv, { cwd: repo, stdio: "inherit", env: { ...process.env, ...env } });
    child.on("exit", (code) => (code === 0 ? ok() : fail(new Error(`${command} ${argv.join(" ")} exited with ${code}`))));
  });

// 1. The app, with its static API, at `base`.
rmSync(out, { recursive: true, force: true });
await run("pnpm", ["--filter", "reel-studio", "exec", "vite", "build", "--outDir", out, "--emptyOutDir"], { REEL_STUDIO_BASE: base, VITE_REEL_STATIC: "1" });

// 2. What browser projects load: the page modules, built once with code shared between them, and
// the page of a project, whose import map names them.
{
  const modules = [...PAGE_MODULES, FRAME_MODULE, RUNTIME_MODULE];
  const fileOf = (spec: string) => spec.replace(/^@/, "").replace(/[^a-z0-9]+/gi, "-");
  const options = pageInputOptions(repo, join(repo, "scene.ts"));
  const aliases = options.resolve.alias;
  const input = Object.fromEntries(modules.map((m) => [fileOf(m), aliases[m] ?? m]));
  const build = await rolldown({ ...options, input, preserveEntrySignatures: "strict" } as never);
  await build.write({ dir: join(out, "runtime"), format: "esm", minify: true, entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js" });
  await build.close();
  const imports = Object.fromEntries(modules.map((m) => [m, `${base}runtime/${fileOf(m)}.js`]));
  const page = playerPage
    .replace("<script>", `<script type="importmap">${JSON.stringify({ imports })}</script><script>`)
    .replace('<script type="module" src="./app.js"></script>', '<script type="module" src="%ENTRY%"></script>');
  writeFileSync(join(out, "runtime/page.html"), page);
  const sw = await rolldown({ input: join(repo, "apps/studio/src/sw/worker.ts"), platform: "browser", logLevel: "warn" });
  await sw.write({ file: join(out, "sw.js"), format: "iife", minify: true });
  await sw.close();
  log(`runtime: ${modules.length} modules`);
}

// 3. A studio server for the compositions.
const port = await freePort();
const server = spawn(process.execPath, ["packages/reel/bin/reel.js", "studio", ...paths, "--port", String(port)], { cwd: repo, stdio: ["ignore", "pipe", "inherit"] });
const api = `http://127.0.0.1:${port}`;
const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(`${api}${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const chrome = await launchChrome(await findChrome());
const site = await serveOut();
const errors: string[] = [];
/** A player page, once its composition is set up; null when it fails. */
async function openPage(url: string) {
  const page = await chrome.newPage();
  page.onLog((type, text) => void (type === "error" && errors.push(`${url}: ${text}`)));
  await page.navigate(url);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate<boolean>("!!window.__reelPlayer")) return page;
    if (await page.evaluate<boolean>("!!window.__reelError")) break;
    await sleep(250);
  }
  await page.close();
  return null;
}
try {
  let list: CompositionInfo[] = [];
  for (let i = 0; ; i++) {
    list = await get<CompositionInfo[]>("/api/compositions").catch(() => []);
    // Each composition's check runs once at the start: wait for every report.
    if (list.length && list.every((c) => c.problems || c.error)) break;
    if (i > 240) throw new Error("reel studio did not check every composition within 2 minutes");
    await sleep(500);
  }

  const compositions: StaticComposition[] = [];
  for (const c of list) {
    const missing = c.problems?.problems.find((p) => MISSING.has(p.code));
    if (c.error || missing) {
      log(`skip ${c.name}: ${c.error?.message ?? missing!.message}`);
      continue;
    }
    const dir = join(out, "players", c.id);
    mkdirSync(dir, { recursive: true });
    errors.length = 0;

    // The player: the bundle the server serves, minified and with no source map (it holds this machine's paths).
    const rawBundle = scrub((await (await fetch(`${c.url}app.js`)).text()).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n"));
    const minified = minifySync("app.js", rawBundle, { compress: true, mangle: true });
    if (minified.errors.length) {
      throw new Error(`${c.name}: minify app.js failed: ${minified.errors.map((e) => e.message).join("; ")}`);
    }
    writeFileSync(join(dir, "app.js"), minified.code);
    writeFileSync(join(dir, "index.html"), playerPage);

    const assets = (await get<{ assets: Asset[] }>(`/api/assets?id=${c.id}`)).assets;
    for (const a of assets) {
      const res = await fetch(new URL(a.src.replace(/^\//, ""), c.url));
      if (!res.ok) throw new Error(`${c.name}: ${a.src}: ${res.status}`);
      const file = join(dir, a.src);
      if (!file.startsWith(dir + "/")) throw new Error(`${c.name}: ${a.src} is outside its folder`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }

    const files: Record<string, string> = {};
    for (const path of [c.entry, ...c.data]) files[path] = (await get<FileText>(`/api/file?id=${c.id}&path=${encodeURIComponent(path)}`)).text;

    // The scene at a dozen frames (nodes a frame shows only, JSX in a `<Show>`, are met too), read
    // in the server's player for the places in the source and in the published one for the stacks
    // its nodes will have: paths taken out of the bundle can move a column.
    const served = await openPage(c.url);
    const published = served && (await openPage(new URL(`players/${c.id}/`, site.url).href));
    if (!served || !published) {
      log(`skip ${c.name}: the player did not start${errors.length ? `: ${errors[0]}` : ""}`);
      await served?.close();
      rmSync(dir, { recursive: true, force: true });
      continue;
    }
    const sources: Record<string, NodeSource> = {};
    let audio: StaticComposition["audio"] = [];
    const last = (await served.evaluate<number>("window.__reelPlayer.config.durationInFrames")) - 1;
    const frames = [...new Set(Array.from({ length: 13 }, (_, i) => Math.round((last * i) / 12)))];
    for (const frame of frames) {
      const snapshot = await served.evaluate<SceneSnapshot>(`window.__reelPlayer.inspect(${frame})`);
      const own = await published.evaluate<SceneSnapshot>(`window.__reelPlayer.inspect(${frame})`);
      const res = await fetch(`${api}/api/inspect?id=${c.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ snapshot }) });
      if (!res.ok) throw new Error(`${c.name}: inspect: ${res.status} ${await res.text()}`);
      const scene = (await res.json()) as Scene;
      const stacks = new Map<number, string | undefined>();
      const keep = (node: SceneSnapshot["nodes"][number]) => {
        stacks.set(node.id, node.meta.at);
        node.children.forEach(keep);
      };
      own.nodes.forEach(keep);
      const visit = (node: SceneNode) => {
        if (node.source && stacks.has(node.id)) sources[stackKey(stacks.get(node.id))] = node.source;
        node.children.forEach(visit);
      };
      scene.nodes.forEach(visit);
      audio = scene.audioTracks.map((t) => t.source ?? null);
    }
    await served.close();
    await published.close();
    if (errors.length) throw new Error(`${c.name}: ${errors.join("\n")}`);
    compositions.push({ id: c.id, name: c.name, entry: c.entry, data: c.data, problems: c.problems as CheckReport | null, files, assets, sources, audio });
    log(`${c.name}: ${Object.keys(sources).length} nodes, ${assets.length} assets`);
  }
  const manifest: StaticManifest = { compositions };
  writeFileSync(join(out, "compositions.json"), scrub(JSON.stringify(manifest)));
  log(`${compositions.length} compositions in ${out} (base ${base})`);
  writeShell();
} finally {
  await chrome.close();
  site.close();
  server.kill();
}

