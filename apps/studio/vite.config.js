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

export default defineConfig({
  plugins: [tvApp({ adapter: "tvstack", baseEnv: "REEL_STUDIO_BASE", background: "#0d1017", workspace: tvui(".") })],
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
