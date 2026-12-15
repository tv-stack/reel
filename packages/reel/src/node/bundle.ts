// Bundles a composition and the page runtime into one ES module with rolldown, cached by the
// files it read: a second run with no file changed reuses the bundle.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ReelError } from "./errors.js";
import { computeLineStarts, isUserFile, lineColOf, type SourceMapJson } from "./sourcemap.ts";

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
    "@tv-stack/renderer source not found. Run `pnpm stack` (clones tv-stack/stack into .stack/) or set REEL_STACK_DIR.",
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

/** Which JSX a `.tsx`/`.jsx` file is written in, from its pragma or its imports; null: neither says. */
export function jsxFlavor(code: string): "react" | "solid" | null {
  const pragma = /@jsxImportSource\s+(\S+)/.exec(code)?.[1];
  if (pragma) return /react/.test(pragma) ? "react" : "solid";
  if (/from\s+["'](?:@js-stack\/reel\/react|react)(?:\/[^"']*)?["']/.test(code)) return "react";
  if (/from\s+["'](?:@js-stack\/reel\/solid|solid-js)(?:\/[^"']*)?["']/.test(code)) return "solid";
  return null;
}

/**
 * Compiles `.tsx`/`.jsx`: a file written for React (see `jsxFlavor`) keeps its JSX for the
 * bundler's own transform (React's automatic runtime); any other goes through Solid's compiler for
 * the renderer (universal mode). A file that says neither follows the entry.
 */
function solidJsx(entryDir: string, entryFlavor: "react" | "solid") {
  return {
    name: "reel-solid-jsx",
    // `solid-js/internal` imports `solid-js` by its own name, and the bundler resolves that
    // self-import with Node's conditions (the server build). Two copies of Solid would not share
    // their reactive graph, so every bare `solid-js` goes to the browser build of one copy.
    resolveId: {
      filter: { id: /^solid-js$/ },
      handler(id: string) {
        const dir = packageDir(id, entryDir) ?? packageDir(id, pkgRoot);
        return dir ? join(dir, "dist/solid.js") : null;
      },
    },
    transform: {
      filter: { id: /\.[jt]sx$/ },
      async handler(code: string, id: string) {
        if ((jsxFlavor(code) ?? entryFlavor) === "react") return null;
        const dir = packageDir("@solidjs/compiler", entryDir) ?? packageDir("@solidjs/compiler", pkgRoot);
        if (!dir) {
          throw new ReelError(
            "bundle-failed",
            "a .tsx/.jsx composition needs Solid: install solid-js, @solidjs/universal and @solidjs/compiler",
          );
        }
        // A native module (CommonJS): loaded only for a composition with JSX.
        const { transformAsync } = createRequire(import.meta.url)(dir) as {
          transformAsync(code: string, o: object): Promise<{ code: string }>;
        };
        const out = await transformAsync(code, {
          filename: id,
          generate: "universal",
          moduleName: "@tv-stack/renderer/solid",
          sourceMap: false,
        });
        return { code: out.code, moduleType: id.endsWith(".tsx") ? "ts" : "js" };
      },
    },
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
 * In studio mode, tags JSX opening elements in user `.tsx`/`.jsx` files with `data-loc="loc:file:line:col"`
 * so the studio inspector can map every rendered `<view>`, `<text>`, and `<Sequence>` back to its
 * exact source location without affecting non-studio builds or shifting any line numbers.
 */
function studioJsxLoc() {
  return {
    name: "reel-studio-jsx-loc",
    transform: {
      filter: { id: /\.[jt]sx$/ },
      async handler(code: string, id: string) {
        if (!isUserFile(id)) return null;
        const { parseSync } = await import("rolldown/utils");
        const lang = id.endsWith(".tsx") ? "tsx" : "jsx";
        const parsed = parseSync(id, code, { lang });
        if (parsed.errors.length) return null;
        // Precompute 1-based line start offsets to turn character offsets into line:column quickly.
        const starts = computeLineStarts(code);
        const insertions: { at: number; text: string }[] = [];
        const walk = (node: unknown) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            for (const item of node) walk(item);
            return;
          }
          const n = node as Record<string, unknown>;
          if (n.type === "JSXOpeningElement") {
            const attrs = (n.attributes as Record<string, unknown>[] | undefined) ?? [];
            const hasLoc = attrs.some(
              (a) => a.type === "JSXAttribute" && (a.name as { name?: string } | undefined)?.name === "data-loc",
            );
            const name = n.name as { end?: number } | undefined;
            const typeArgs = n.typeArguments as { end?: number } | null | undefined;
            const insertAt = typeArgs?.end ?? name?.end;
            if (!hasLoc && typeof insertAt === "number" && typeof n.start === "number") {
              const { line, column } = lineColOf(starts, n.start);
              insertions.push({ at: insertAt, text: ` data-loc=${JSON.stringify(`loc:${id}:${line}:${column}`)}` });
            }
          }
          for (const k of Object.keys(n)) {
            if (k === "type" || k === "start" || k === "end") continue;
            const v = n[k];
            if (v && typeof v === "object") walk(v);
          }
        };
        walk(parsed.program);
        if (!insertions.length) return null;
        insertions.sort((a, b) => b.at - a.at);
        let out = code;
        for (const ins of insertions) out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
        return { code: out, map: null };
      },
    },
  };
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
  const renderer = rendererEntry();
  const alias: Record<string, string> = {
    "@tv-stack/renderer/solid/jsx-runtime": join(dirname(renderer), "solid/jsx-runtime.ts"),
    "@tv-stack/renderer/solid": join(dirname(renderer), "solid.ts"),
    "@tv-stack/renderer/subpixel": join(dirname(renderer), "subpixel.ts"),
    "@tv-stack/renderer": renderer,
    "@js-stack/reel/browser": join(pkgRoot, "src/browser/index.ts"),
    "@js-stack/reel/layout": join(pkgRoot, "src/layout.ts"),
    "@js-stack/reel/video": join(pkgRoot, "src/video.ts"),
    "@js-stack/reel/svg": join(pkgRoot, "src/svg.ts"),
    "@js-stack/reel/charts": join(pkgRoot, "src/charts.ts"),
    "@js-stack/reel/transitions": join(pkgRoot, "src/transitions.ts"),
    "@js-stack/reel/solid/transitions": join(pkgRoot, "src/solid/transitions.ts"),
    "@js-stack/reel/react/transitions": join(pkgRoot, "src/react/transitions.ts"),
    "@js-stack/reel/react/jsx-runtime": join(pkgRoot, "src/react/jsx-runtime.ts"),
    "@js-stack/reel/react/jsx-dev-runtime": join(pkgRoot, "src/react/jsx-dev-runtime.ts"),
    "@js-stack/reel/react": join(pkgRoot, "src/react.ts"),
    "@js-stack/reel/solid": join(pkgRoot, "src/solid.ts"),
    "@js-stack/reel": join(pkgRoot, "src/index.ts"),
  };
  for (const name of SOLID_PACKAGES) {
    const found = packageDir(name, entryDir) ?? packageDir(name, pkgRoot);
    if (found) alias[name] = found;
  }
  for (const name of REACT_PACKAGES) {
    const found = packageDir(name, entryDir) ?? packageDir(name, pkgRoot);
    if (found) alias[name] = found;
  }
  const entryFlavor = /\.[jt]sx$/.test(entry) && existsSync(entry) ? (jsxFlavor(readFileSync(entry, "utf8")) ?? "solid") : "solid";
  let out;
  try {
    const build = await rolldown({
      input,
      platform: "browser",
      logLevel: "warn",
      resolve: { alias },
      // React's JSX for the files the Solid plugin leaves as they are; React's production build.
      transform: {
        jsx: { runtime: "automatic", importSource: "@js-stack/reel/react" },
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
      },
      plugins: [...(options?.studio ? [studioJsxLoc()] : []), solidJsx(entryDir, entryFlavor)],
      // A project's tsconfig may say `"jsx": "preserve"` (for Solid): the JSX settings above win,
      // which the bundler would warn about on every build.
      onLog(level, log, handler) {
        if (log.code !== "CONFIGURATION_FIELD_CONFLICT" && log.code !== "SOURCEMAP_BROKEN") handler(level, log);
      },
    });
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

/** A bundler failure as a `bundle-failed` error with the file and line of the first problem. */
function bundleError(e: unknown): ReelError {
  if (e instanceof ReelError) return e;
  const first = (e as { errors?: { message?: string; id?: string; loc?: { line: number; column: number; file?: string } }[] })
    .errors?.[0];
  const raw = first?.message ?? (e instanceof Error ? e.message : String(e));
  // The bundler's message starts with `[KIND] what`, then a drawing of the place: keep the first line.
  const message = raw.split("\n")[0]!.replace(/^\[[A-Z_]+\]\s*/, "");
  return new ReelError("bundle-failed", message, {
    file: first?.loc?.file ?? first?.id,
    line: first?.loc?.line,
    column: first?.loc ? first.loc.column + 1 : undefined,
    cause: e,
  });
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
