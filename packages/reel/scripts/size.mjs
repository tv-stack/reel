// The size check: bundles each entry a composition imports, minified, and fails when one grows
// past its budget or pulls in a module it must not (the core never loads Solid, React, the renderer,
// the muxer or Node built-ins; optional parts live on their own subpaths). Peers stay external,
// as they are in an app. Run: `pnpm size`. After an intended change, raise the budget here.
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const src = (p) => fileURLToPath(new URL(`../src/${p}`, import.meta.url));

const entries = [
  {
    name: "@js-stack/reel",
    input: src("index.ts"),
    budget: 3_000,
    forbid: [/solid/, /react/, /tv-stack|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/solid",
    input: src("solid.ts"),
    budget: 1_500,
    external: [/^solid-js/, /^@solidjs\//, /^@tv-stack\//],
    forbid: [/mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/react",
    input: src("react.ts"),
    budget: 2_500,
    external: [/^react($|\/)/, /^react-reconciler/, /^@tv-stack\//],
    forbid: [/solid/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/layout",
    input: src("layout.ts"),
    budget: 1_200,
    forbid: [/solid/, /react/, /tv-stack|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/schema",
    input: src("schema.ts"),
    budget: 900,
    forbid: [/solid/, /react/, /tv-stack|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  // The opt-in content entries: each its own budget, none pulls in an adapter, and only the video
  // entry loads the demuxer (mediabunny, a dependency, kept external here as in an app).
  {
    name: "@js-stack/reel/video",
    input: src("video.ts"),
    budget: 2_200,
    external: [/^mediabunny/, /^@tv-stack\//],
    forbid: [/solid/, /react/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/svg",
    input: src("svg.ts"),
    budget: 2_500,
    external: [/^@tv-stack\//],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/charts",
    input: src("charts.ts"),
    budget: 5_000,
    external: [/^@tv-stack\//],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/transitions",
    input: src("transitions.ts"),
    budget: 1_700,
    external: [/^@tv-stack\//],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/solid/transitions",
    input: src("solid/transitions.ts"),
    budget: 2_000,
    external: [/^solid-js/, /^@solidjs\//, /^@tv-stack\//],
    forbid: [/react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/react/transitions",
    input: src("react/transitions.ts"),
    budget: 2_200,
    external: [/^react($|\/)/, /^react-reconciler/, /^@tv-stack\//],
    forbid: [/solid/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
];

let failed = false;
for (const e of entries) {
  const build = await rolldown({
    input: e.input,
    platform: "browser",
    logLevel: "silent",
    external: e.external ?? [],
  });
  const { output } = await build.generate({ format: "esm", minify: true });
  await build.close();
  const chunk = output.find((o) => o.type === "chunk");
  // Bundled files and the imports left external (peers, or anything that did not resolve).
  const modules = [...chunk.moduleIds, ...chunk.imports].map((id) => id.replace(/\\/g, "/"));
  const bad = modules.filter((id) => e.forbid.some((r) => r.test(id)));
  const gz = gzipSync(chunk.code).length;
  const over = gz > e.budget;
  failed ||= over || bad.length > 0;
  console.log(
    `${over || bad.length ? "FAIL" : "ok  "} ${e.name}: ${chunk.code.length} B min, ${gz} B gzip (budget ${e.budget})`,
  );
  for (const id of bad) console.log(`     must not import ${id}`);
}
process.exit(failed ? 1 : 0);
