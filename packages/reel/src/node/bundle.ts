// Bundles a composition and the page runtime into one ES module with rolldown, cached by the
// files it read: a second run with no file changed reuses the bundle.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "../..");
const runtime = join(pkgRoot, "src/browser/runtime.ts");

/** The renderer's source: REEL_STACK_DIR, or the .stack checkout next to this repo's root. */
export function rendererEntry(): string {
  const candidates = [
    process.env.REEL_STACK_DIR,
    resolve(pkgRoot, "../../.stack"),
    resolve(process.cwd(), ".stack"),
  ].filter((d): d is string => !!d);
  for (const dir of candidates) {
    const file = join(dir, "packages/renderer/src/index.ts");
    if (existsSync(file)) return file;
  }
  throw new Error(
    "reel: @tv-stack/renderer source not found. Run `pnpm stack` (clones tv-stack/stack into .stack/) or set REEL_STACK_DIR.",
  );
}

interface Manifest {
  files: Record<string, number>;
}

export interface Bundle {
  code: string;
  cached: boolean;
  ms: number;
}

export async function bundle(entry: string, cacheDir: string): Promise<Bundle> {
  const t0 = performance.now();
  const abs = resolve(entry);
  const key = createHash("sha1").update(abs).digest("hex").slice(0, 12);
  const dir = join(cacheDir, key);
  const jsFile = join(dir, "app.js");
  const manifestFile = join(dir, "manifest.json");
  if (existsSync(manifestFile) && existsSync(jsFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Manifest;
    const fresh = Object.entries(manifest.files).every(
      ([file, mtime]) => existsSync(file) && statSync(file).mtimeMs === mtime,
    );
    if (fresh) return { code: readFileSync(jsFile, "utf8"), cached: true, ms: performance.now() - t0 };
  }
  mkdirSync(dir, { recursive: true });
  const main = join(dir, "main.ts");
  writeFileSync(
    main,
    `import composition from ${JSON.stringify(abs)};\nimport { boot } from ${JSON.stringify(runtime)};\n` +
      `boot(composition).catch((e) => { window.__reelError = String(e && e.stack || e); });\n`,
  );
  // Loaded only when the cache misses: a cached render never pays for the bundler.
  const { rolldown } = await import("rolldown");
  const build = await rolldown({
    input: main,
    platform: "browser",
    logLevel: "warn",
    resolve: {
      alias: {
        "@tv-stack/renderer": rendererEntry(),
        "@js-stack/reel": join(pkgRoot, "src/index.ts"),
      },
    },
  });
  const out = await build.generate({ format: "esm", minify: false });
  await build.close();
  const chunk = out.output.find((o) => o.type === "chunk");
  if (!chunk || chunk.type !== "chunk") throw new Error("reel: bundle produced no chunk");
  const files: Record<string, number> = {};
  for (const id of chunk.moduleIds) {
    if (existsSync(id) && id !== main) files[id] = statSync(id).mtimeMs;
  }
  writeFileSync(jsFile, chunk.code);
  writeFileSync(manifestFile, JSON.stringify({ files } satisfies Manifest));
  return { code: chunk.code, cached: false, ms: performance.now() - t0 };
}
