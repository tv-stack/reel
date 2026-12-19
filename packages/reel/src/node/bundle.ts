// Bundles a composition and the page runtime into one ES module with rolldown, cached by the
// files it read: a second run with no file changed reuses the bundle.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ReelError } from "./errors.js";
import { bundleError, jsxFlavor, PAGE_TRANSFORM, quietLogs, SOLID_OPTIONS, solidJsxTransform, studioJsxLoc, type SolidCompile } from "./jsx.ts";
import type { SourceMapJson } from "./sourcemap.ts";
import { FRAME_MODULE, RUNTIME_MODULE } from "../shared/modules.ts";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "../..");
const runtime = join(pkgRoot, "src/browser/runtime.ts");
const studioFrame = join(pkgRoot, "src/studio/frame.ts");

/**
 * The renderer's source: REEL_STACK_DIR, the .stack checkout next to this repo's root, or the copy
 * the published package carries in vendor/ (the renderer is not on npm, so the package brings its
 * TypeScript source and bundles it like the rest of the page).
 */
export function rendererEntry(): string {
  const candidates = [
    process.env.REEL_STACK_DIR && join(process.env.REEL_STACK_DIR, "packages/renderer/src"),
    resolve(pkgRoot, "../../.stack/packages/renderer/src"),
    resolve(process.cwd(), ".stack/packages/renderer/src"),
    join(pkgRoot, "vendor/renderer/src"),
  ].filter((d): d is string => !!d);
  for (const dir of candidates) {
    const file = join(dir, "index.ts");
    if (existsSync(file)) return file;
  }
  throw new ReelError(
    "internal",
    "@js-stack/renderer source not found. Run `pnpm stack` (clones vie-stack/stack into .stack/) or set REEL_STACK_DIR.",
  );
}

/** The folder of package `name` seen from `from` (walking up `node_modules`), or null. */
function packageDir(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(dir) === dir) return null;
  }
}

/**
 * The package the renderer's Solid binding imports, which its source folder (.stack) does not
 * have installed: found from the composition, then from reel. (It finds its own solid-js.)
 */
const SOLID_PACKAGES = ["@solidjs/universal"];

/** The packages of the React adapter, resolved to one copy (a second React would not share hooks). */
const REACT_PACKAGES = ["react", "react-reconciler", "scheduler"];

export { jsxFlavor } from "./jsx.ts";

/** Solid's native compiler (a CommonJS module), loaded only for a composition with Solid JSX. */
function nativeSolid(entryDir: string): SolidCompile {
  return async (code, id) => {
    const dir = packageDir("@solidjs/compiler", entryDir) ?? packageDir("@solidjs/compiler", pkgRoot);
    if (!dir) {
      throw new ReelError(
        "bundle-failed",
        "a .tsx/.jsx composition needs Solid: install solid-js, @solidjs/universal and @solidjs/compiler",
      );
    }
    const { transformAsync } = createRequire(import.meta.url)(dir) as {
      transformAsync(code: string, o: object): Promise<{ code: string }>;
    };
    return (await transformAsync(code, { filename: id, ...SOLID_OPTIONS })).code;
  };
}

/**
 * Compiles `.tsx`/`.jsx` with Solid (see `solidJsxTransform`), and resolves `solid-js` to one copy.
 * `solid-js/internal` imports `solid-js` by its own name, and the bundler resolves that
 * self-import with Node's conditions (the server build). Two copies of Solid would not share
 * their reactive graph, so every bare `solid-js` goes to the browser build of one copy.
 */
function solidJsx(entryDir: string, entryFlavor: "react" | "solid") {
  return {
    name: "reel-solid-jsx",
    resolveId: {
      filter: { id: /^solid-js$/ },
      handler(id: string) {
        const dir = packageDir(id, entryDir) ?? packageDir(id, pkgRoot);
        return dir ? join(dir, "dist/solid.js") : null;
      },
    },
    transform: solidJsxTransform(nativeSolid(entryDir), entryFlavor),
  };
}

/**
 * Where each module the page brings is read from: reel's entries, the renderer and its Solid
 * binding, and the Solid and React packages (one copy each), found from `entryDir` first.
 */
export function pageAliases(entryDir: string): Record<string, string> {
  const renderer = rendererEntry();
  const alias: Record<string, string> = {
    "@js-stack/renderer/solid/jsx-runtime": join(dirname(renderer), "solid/jsx-runtime.ts"),
    "@js-stack/renderer/solid": join(dirname(renderer), "solid.ts"),
    "@js-stack/renderer/resize": join(dirname(renderer), "resize.ts"),
    "@js-stack/renderer": renderer,
    "@js-stack/reel/browser": join(pkgRoot, "src/browser/index.ts"),
    "@js-stack/reel/layout": join(pkgRoot, "src/layout.ts"),
    "@js-stack/reel/video": join(pkgRoot, "src/video.ts"),
    "@js-stack/reel/svg": join(pkgRoot, "src/svg.ts"),
    "@js-stack/reel/charts": join(pkgRoot, "src/charts.ts"),
    "@js-stack/reel/schema": join(pkgRoot, "src/schema.ts"),
    "@js-stack/reel/transitions": join(pkgRoot, "src/transitions.ts"),
    "@js-stack/reel/solid/transitions": join(pkgRoot, "src/solid/transitions.ts"),
    "@js-stack/reel/react/transitions": join(pkgRoot, "src/react/transitions.ts"),
    "@js-stack/reel/react/jsx-runtime": join(pkgRoot, "src/react/jsx-runtime.ts"),
    "@js-stack/reel/react/jsx-dev-runtime": join(pkgRoot, "src/react/jsx-dev-runtime.ts"),
    "@js-stack/reel/react": join(pkgRoot, "src/react.ts"),
    "@js-stack/reel/solid/jsx-runtime": join(pkgRoot, "src/solid/jsx-runtime.ts"),
    "@js-stack/reel/solid": join(pkgRoot, "src/solid.ts"),
    "@js-stack/reel": join(pkgRoot, "src/index.ts"),
    [FRAME_MODULE]: studioFrame,
    [RUNTIME_MODULE]: runtime,
  };
  for (const name of SOLID_PACKAGES) {
    const found = packageDir(name, entryDir) ?? packageDir(name, pkgRoot);
    if (found) alias[name] = found;
  }
  for (const name of REACT_PACKAGES) {
    const found = packageDir(name, entryDir) ?? packageDir(name, pkgRoot);
    if (found) alias[name] = found;
  }
  return alias;
}

/**
 * The bundler's input options for page code: reel, the renderer and Solid resolve to their
 * source, and `.tsx`/`.jsx` files compile with Solid. `entry` is the composition's own file, whose
 * JSX the files that do not say follow.
 */
export function pageInputOptions(entryDir: string, entry: string, options?: { studio?: boolean }) {
  const entryFlavor = /\.[jt]sx$/.test(entry) && existsSync(entry) ? (jsxFlavor(readFileSync(entry, "utf8")) ?? "solid") : "solid";
  return {
    platform: "browser" as const,
    logLevel: "warn" as const,
    resolve: { alias: pageAliases(entryDir) },
    transform: PAGE_TRANSFORM,
    plugins: [...(options?.studio ? [studioJsxLoc()] : []), solidJsx(entryDir, entryFlavor)],
    onLog: quietLogs,
  };
}

interface Manifest {
  files: Record<string, number>;
}

export interface Bundle {
  code: string;
  /** The source map of `code` (sources are absolute paths). */
  map: SourceMapJson | null;
  /** The files the bundle read (the composition's own and the packages it imports). */
  files: string[];
  cached: boolean;
  ms: number;
}

/**
 * Bundles one module for the page, as one ESM file: reel, the renderer and Solid resolve to their
 * source, and `.tsx`/`.jsx` files compile with Solid. `entryDir` is where the composition's own
 * packages are looked up first.
 */
export async function bundleModule(
  input: string,
  entryDir: string,
  /** The composition's own file, whose JSX the files that do not say follow. */
  entry: string = input,
  options?: { studio?: boolean },
): Promise<{ code: string; map: SourceMapJson | null; moduleIds: string[] }> {
  const { rolldown } = await import("rolldown");
  let out;
  try {
    const build = await rolldown({ input, ...pageInputOptions(entryDir, entry, options) });
    // One file: the page loads only `app.js`, so dynamic imports are inlined. The source map
    // names each source by its absolute path, for errors and `reel check`.
    out = await build.generate({
      format: "esm",
      minify: false,
      codeSplitting: false,
      sourcemap: true,
      sourcemapPathTransform: (source: string, mapPath: string) => resolve(dirname(mapPath), source),
    });
    await build.close();
  } catch (e) {
    throw bundleError(e);
  }
  const chunk = out.output.find((o) => o.type === "chunk");
  if (!chunk || chunk.type !== "chunk") throw new ReelError("internal", "the bundle produced no chunk");
  const map = chunk.map ? { sources: chunk.map.sources.map((x) => x ?? ""), mappings: chunk.map.mappings } : null;
  return { code: chunk.code, map, moduleIds: chunk.moduleIds };
}

/** Writes a cache file in one step: another session bundling or reading the same composition never sees half of it. */
function writeAtomic(file: string, text: string): void {
  const temp = `${file}.${process.pid}-${++writes}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}
let writes = 0;

/**
 * Bundles a composition for a page: `cli` with the runtime the CLI drives (stills, renders,
 * checks), `studio` with the player of `reel preview`.
 */
export async function bundle(entry: string, cacheDir: string, kind: "cli" | "studio" = "cli"): Promise<Bundle> {
  const t0 = performance.now();
  const abs = resolve(entry);
  const key = createHash("sha1").update(kind === "cli" ? abs : `${abs}\u0000studio`).digest("hex").slice(0, 12);
  const dir = join(cacheDir, key);
  const jsFile = join(dir, "app.js");
  const manifestFile = join(dir, "manifest.json");
  const mapFile = join(dir, "app.js.map");
  if (existsSync(manifestFile) && existsSync(jsFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Manifest;
    const fresh = Object.entries(manifest.files).every(
      ([file, mtime]) => existsSync(file) && statSync(file).mtimeMs === mtime,
    );
    if (fresh) {
      return {
        code: readFileSync(jsFile, "utf8"),
        map: existsSync(mapFile) ? (JSON.parse(readFileSync(mapFile, "utf8")) as SourceMapJson) : null,
        files: Object.keys(manifest.files),
        cached: true,
        ms: performance.now() - t0,
      };
    }
  }
  mkdirSync(dir, { recursive: true });
  const main = join(dir, "main.ts");
  writeAtomic(
    main,
    kind === "cli"
      ? `import composition from ${JSON.stringify(abs)};\nimport { boot, pageError } from ${JSON.stringify(runtime)};\n` +
          `boot(composition).catch((e) => { window.__reelError = pageError(e, "setup-failed"); });\n`
      : // The composition is imported dynamically: an error while it loads is the player's to show.
        `import { play } from ${JSON.stringify(studioFrame)};\nplay(() => import(${JSON.stringify(abs)}));\n`,
  );
  // Loaded only when the cache misses: a cached render never pays for the bundler.
  const started = Date.now();
  const chunk = await bundleModule(main, dirname(abs), abs, { studio: kind === "studio" });
  // The bundler itself is part of the key: a change to how bundles are made remakes them.
  const files: Record<string, number> = { [fileURLToPath(import.meta.url)]: statSync(fileURLToPath(import.meta.url)).mtimeMs };
  for (const id of chunk.moduleIds) {
    if (!existsSync(id) || id === main) continue;
    const mtime = statSync(id).mtimeMs;
    // Saved while the bundler ran: it may have read the version before, so this bundle must not
    // pass as fresh for the file as it is now (-1 is no file's time, so the next call bundles again).
    files[id] = mtime >= started && mtime <= Date.now() ? -1 : mtime;
  }
  writeAtomic(jsFile, chunk.code);
  if (chunk.map) writeAtomic(mapFile, JSON.stringify(chunk.map));
  writeAtomic(manifestFile, JSON.stringify({ files } satisfies Manifest));
  return { code: chunk.code, map: chunk.map, files: Object.keys(files), cached: false, ms: performance.now() - t0 };
}
