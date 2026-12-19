import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { tvApp } from "../../vendor/tv-ui/packages/app/src/vite.ts";

const src = (path) => fileURLToPath(new URL(path, import.meta.url));
const tvui = (path) => src(`../../vendor/tv-ui/${path}`);
const stack = (path) => tvui(`vendor/stack/packages/${path}`);
const shim = (name) => src(`src/api/browser/shims/${name}.ts`);
// The raw binding of rolldown's WASM build: its parser, which the package does not export on its own.
const rolldownBinding = fileURLToPath(new URL("dist/rolldown-binding.wasi-browser.js", import.meta.resolve("@rolldown/browser/package.json")));

// tv-ui's app preset (@tv-ui/app/vite) for @tv-ui/adapter-viestack: Solid's JSX, the page's CSS and
// meta, the font and the build target. `workspace` runs the @tv-ui packages from source in the
// vendor/tv-ui submodule, and the renderer runs from tv-ui's own copy of it, so there is no build
// step before `pnpm studio:dev`. (reel's players draw with reel's own pinned renderer, in a page of
// their own: the two never meet.)
//
// In development the API of a running studio is proxied: start one with
// `pnpm reel studio --port 3777`, or set REEL_STUDIO_URL.
const studio = process.env.REEL_STUDIO_URL ?? "http://127.0.0.1:3777";
const proxy = { target: studio, changeOrigin: true, headers: { origin: studio } };

/**
 * Eliminates startup waterfalls in both server and static modes:
 * - sets `data-theme` and `lang` synchronously before first paint so the splash matches the saved theme/language;
 * - preloads the UI web font in parallel with the entry bundle;
 * - starts fetching `compositions.json` (static) or `/api/compositions` (server) in `<head>` while JS downloads.
 */
function studioBoot() {
  let base = "./";
  const isStatic = process.env.VITE_REEL_STATIC === "1";
  return {
    name: "reel-studio:boot",
    configResolved(resolved) {
      base = resolved.base;
    },
    transformIndexHtml() {
      const root = base.endsWith("/") ? base : `${base}/`;
      const dataUrl = isStatic ? `${root}compositions.json` : "/api/compositions";
      const bootScript = [
        "(() => {",
        "  try {",
        '    const t = localStorage.getItem("reel-studio.theme");',
        '    if (t === \'"light"\' || t === "light") document.documentElement.dataset.theme = "light";',
        '    const l = localStorage.getItem("reel-studio.lang");',
        '    if (l === \'"vi"\' || l === "vi") document.documentElement.lang = "vi";',
        "  } catch {}",
        `  globalThis.reelBoot = fetch(${JSON.stringify(dataUrl)}).then((r) => (r.ok ? r.json() : null)).catch(() => null);`,
        "})();",
      ].join("\n");
      return [
        { tag: "script", children: bootScript, injectTo: "head-prepend" },
        {
          tag: "link",
          attrs: { rel: "preload", as: "font", type: "font/woff", crossorigin: "", href: `${root}fonts/Roboto-Regular.woff` },
          injectTo: "head",
        },
      ];
    },
  };
}

export default defineConfig({
  plugins: [tvApp({ adapter: "viestack", baseEnv: "REEL_STUDIO_BASE", background: "#101010", workspace: tvui(".") }), studioBoot()],
  resolve: {
    alias: [
      { find: /^@tv-ui\/adapter-test$/, replacement: tvui("packages/adapter-test/src/index.ts") },
      { find: /^@js-stack\/renderer$/, replacement: stack("renderer/src/index.ts") },
      { find: /^@js-stack\/renderer\/(.+)$/, replacement: stack("renderer/src/$1.ts") },
      { find: /^@vie-stack\/focus$/, replacement: stack("focus/src/index.ts") },
      // Browser projects (src/api/browser) run reel's studio code from packages/reel in the page: its
      // Node modules are the page's own small versions of them (tsconfig.json says the same).
      { find: /^node:fs$/, replacement: shim("fs") },
      { find: /^node:path$/, replacement: shim("path") },
      { find: /^node:crypto$/, replacement: shim("crypto") },
      { find: /^rolldown\/utils$/, replacement: shim("rolldown-utils") },
      { find: /^reel-rolldown-binding$/, replacement: rolldownBinding },
    ],
    // One copy of Solid for the app, tv-ui and the renderer.
    dedupe: ["solid-js", "@solidjs/universal", "@solidjs/web"],
  },
  server: { proxy: { "/api": proxy, "/events": proxy } },
  build: { chunkSizeWarningLimit: 900, target: "es2022" },
  // The WASM builds' workers are ES modules.
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@rolldown/browser", "@solidjs/compiler-wasm32-wasi"] },
  // Tests take Solid's client build (the default node condition picks its non-reactive server build).
  ssr: { resolve: { conditions: ["browser", "development"] } },
  test: { include: ["src/**/*.test.{ts,tsx}"], server: { deps: { inline: [/solid-js/, /@solidjs/] } } },
});
