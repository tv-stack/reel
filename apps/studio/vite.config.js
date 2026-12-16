import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { tvApp } from "../../vendor/tv-ui/packages/app/src/vite.ts";

const src = (path) => fileURLToPath(new URL(path, import.meta.url));
const tvui = (path) => src(`../../vendor/tv-ui/${path}`);
const stack = (path) => tvui(`vendor/stack/packages/${path}`);

// tv-ui's app preset (@tv-ui/app/vite) for @tv-ui/adapter-tvstack: Solid's JSX, the page's CSS and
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
  plugins: [tvApp({ adapter: "tvstack", baseEnv: "REEL_STUDIO_BASE", background: "#101010", workspace: tvui(".") }), studioBoot()],
  resolve: {
    alias: [
      { find: /^@tv-ui\/adapter-test$/, replacement: tvui("packages/adapter-test/src/index.ts") },
      { find: /^@tv-stack\/renderer$/, replacement: stack("renderer/src/index.ts") },
      { find: /^@tv-stack\/renderer\/(.+)$/, replacement: stack("renderer/src/$1.ts") },
      { find: /^@tv-stack\/focus$/, replacement: stack("focus/src/index.ts") },
    ],
    // One copy of Solid for the app, tv-ui and the renderer.
    dedupe: ["solid-js", "@solidjs/universal", "@solidjs/web"],
  },
  server: { proxy: { "/api": proxy, "/events": proxy } },
  build: { chunkSizeWarningLimit: 900 },
  // Tests take Solid's client build (the default node condition picks its non-reactive server build).
  ssr: { resolve: { conditions: ["browser", "development"] } },
  test: { include: ["src/**/*.test.{ts,tsx}"], server: { deps: { inline: [/solid-js/, /@solidjs/] } } },
});
