// Bundles a browser project's composition in the page, with rolldown (its WASM build in the static
// studio, the Node build in tests): the same bundler, JSX handling and settings as `reel studio`'s
// (packages/reel/src/node/bundle.ts and jsx.ts). Only the project's own files are bundled; reel,
// the renderer, Solid and React stay imports, which the player page's import map resolves to one
// shared build of them (apps/studio/scripts/static.ts writes it).
import { bundleError, jsxFlavor, PAGE_TRANSFORM, quietLogs, solidJsxTransform, studioJsxLoc, type SolidCompile } from "../../../../../packages/reel/src/node/jsx.ts";
import type { SourceMapJson } from "../../../../../packages/reel/src/node/sourcemap.ts";
import { FRAME_MODULE, isPageModule, RUNTIME_MODULE } from "../../../../../packages/reel/src/shared/modules.ts";
import { dirname, normalize, resolve } from "./shims/path.ts";

/** Where a project's files are in the bundler's eyes. */
export const ROOT = "/project";
const MAIN = "/__reel_main.ts";

/** The part of rolldown's API the compiler uses (the same in its Node and WASM builds). */
export type Rolldown = (options: Record<string, unknown>) => Promise<{
  generate(options: Record<string, unknown>): Promise<{ output: { type: string; code?: string; map?: { sources: (string | null)[]; mappings: string } | null; moduleIds?: string[] }[] }>;
  close(): Promise<void>;
}>;

export interface Build {
  code: string;
  /** Its source map; sources are absolute (`/project/scene.ts`). */
  map: SourceMapJson | null;
  /** The JSON files it imports, relative to the project. */
  data: string[];
}

/** What a page runs: `studio` the studio's player, `cli` the page an export drives (the CLI's runtime). */
export type BuildKind = "studio" | "cli";

const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", "/index.ts", "/index.tsx", "/index.js"];

/** The entry that starts a page: the player of the studio, or the runtime of an export. */
function mainCode(kind: BuildKind, entry: string): string {
  const file = JSON.stringify(`${ROOT}/${entry}`);
  return kind === "studio"
    ? `import { play } from ${JSON.stringify(FRAME_MODULE)};\nplay(() => import(${file}));\n`
    : `import composition from ${file};\nimport { boot, pageError } from ${JSON.stringify(RUNTIME_MODULE)};\n` +
        `boot(composition).catch((e) => { window.__reelError = pageError(e, "setup-failed"); });\n`;
}

export interface CompileOptions {
  rolldown: Rolldown;
  /** Solid's compiler, loaded the first time a project has Solid JSX. */
  solid?: () => Promise<SolidCompile>;
}

/** Bundles `files` (text by path, relative to the project) from `entry`. Throws a `bundle-failed` ReelError. */
export async function compile(o: CompileOptions, files: ReadonlyMap<string, string>, entry: string, kind: BuildKind): Promise<Build> {
  const at = (path: string) => `${ROOT}/${path}`;
  const text = new Map<string, string>([...files].map(([path, t]) => [at(path), t]));
  text.set(MAIN, mainCode(kind, entry));
  const entryText = files.get(entry) ?? "";
  const entryFlavor = /\.[jt]sx$/.test(entry) ? (jsxFlavor(entryText) ?? "solid") : "solid";
  let solid: Promise<SolidCompile> | null = null;
  const solidCompile: SolidCompile = async (code, id) => {
    if (!o.solid) throw new Error("Solid JSX cannot be compiled here");
    solid ??= o.solid();
    return (await solid)(code, id);
  };
  const project = {
    name: "reel-browser-project",
    resolveId(id: string, importer?: string) {
      if (isPageModule(id)) return { id, external: true };
      if (id.startsWith(".") || id.startsWith("/")) {
        const base = id.startsWith("/") ? normalize(id) : resolve(importer ? dirname(importer) : ROOT, id);
        for (const ext of EXTENSIONS) if (text.has(base + ext)) return base + ext;
        return null;
      }
      throw new Error(`"${id}" is not available here: a composition in the browser studio imports @js-stack/reel and its entries, @tv-stack/renderer, solid-js and react, and its own files`);
    },
    load(id: string) {
      const t = text.get(id);
      if (t === undefined) return null;
      return id.endsWith(".json") ? { code: t, moduleType: "json" } : t;
    },
  };
  let out;
  try {
    const build = await o.rolldown({
      input: MAIN,
      cwd: "/",
      platform: "browser",
      logLevel: "warn",
      transform: PAGE_TRANSFORM,
      plugins: [project, ...(kind === "studio" ? [studioJsxLoc()] : []), { name: "reel-solid-jsx", transform: solidJsxTransform(solidCompile, entryFlavor) }],
      onLog: quietLogs,
    });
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
  const chunk = out.output.find((x) => x.type === "chunk");
  if (!chunk?.code) throw bundleError(new Error("the bundle produced no chunk"));
  const map = chunk.map ? { sources: chunk.map.sources.map((s) => s ?? ""), mappings: chunk.map.mappings } : null;
  const data = (chunk.moduleIds ?? []).filter((id) => id.startsWith(`${ROOT}/`) && id.endsWith(".json")).map((id) => id.slice(ROOT.length + 1));
  // The code a stack names `app.js` (the file the player page loads), without the map's comment.
  return { code: chunk.code.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n"), map, data };
}
