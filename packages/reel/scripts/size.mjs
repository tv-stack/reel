// The size check: bundles each entry a composition imports, minified, and fails when one grows
// past its budget or pulls in a module it must not (the core never loads Solid, React, the renderer,
// the muxer or Node built-ins; optional parts live on their own subpaths). Peers stay external,
// as they are in an app. Run: `pnpm size`. After an intended change, raise the budget here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const src = (p) => fileURLToPath(new URL(`../src/${p}`, import.meta.url));

const entries = [
  {
    name: "@js-stack/reel",
    input: src("index.ts"),
    budget: 3_000,
    forbid: [/solid/, /react/, /(?:tv|vie)-stack|js-stack\/renderer|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/solid",
    input: src("solid.ts"),
    budget: 1_500,
    external: [/^solid-js/, /^@solidjs\//, /^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/react",
    input: src("react.ts"),
    budget: 2_500,
    external: [/^react($|\/)/, /^react-reconciler/, /^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/solid/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/layout",
    input: src("layout.ts"),
    budget: 1_200,
    forbid: [/solid/, /react/, /(?:tv|vie)-stack|js-stack\/renderer|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/schema",
    input: src("schema.ts"),
    budget: 900,
    forbid: [/solid/, /react/, /(?:tv|vie)-stack|js-stack\/renderer|\.stack\//, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  // The opt-in content entries: each its own budget, none pulls in an adapter, and only the video
  // entry loads the demuxer (mediabunny, a dependency, kept external here as in an app).
  {
    name: "@js-stack/reel/video",
    input: src("video.ts"),
    budget: 2_200,
    external: [/^mediabunny/, /^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/solid/, /react/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/svg",
    input: src("svg.ts"),
    budget: 2_500,
    external: [/^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/charts",
    input: src("charts.ts"),
    budget: 5_000,
    external: [/^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/transitions",
    input: src("transitions.ts"),
    budget: 1_700,
    external: [/^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/solid/, /react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/solid/transitions",
    input: src("solid/transitions.ts"),
    budget: 2_000,
    external: [/^solid-js/, /^@solidjs\//, /^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
    forbid: [/react/, /mediabunny/, /^node:/, /\/reel\/src\/(draw|browser|node)\//],
  },
  {
    name: "@js-stack/reel/react/transitions",
    input: src("react/transitions.ts"),
    budget: 2_200,
    external: [/^react($|\/)/, /^react-reconciler/, /^@(?:tv|vie)-stack\//, /^@js-stack\/renderer($|\/)/],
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
// The studio app, when it is built. The local app (`pnpm build:studio`, what `reel studio` serves)
// never carries the browser projects' compiler: no WASM, no rolldown, no muxer. The static app
// (`pnpm build:studio:static`) loads them only when a browser project needs them, so its first
// load stays as small as the local one; the lazy parts have budgets of their own.
const studio = fileURLToPath(new URL("../../../apps/studio/", import.meta.url));
const gz = (file) => gzipSync(readFileSync(file)).length;
const kb = (n) => `${Math.round(n / 1024)} KB`;
/** The files the page loads before anything is pressed: index.html's script and its static imports. */
function firstLoad(dir) {
  const html = readFileSync(join(dir, "index.html"), "utf8");
  const start = /<script[^>]+src="[^"]*?(assets\/[^"]+\.js)"/.exec(html)?.[1];
  const seen = new Set();
  const visit = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const code = readFileSync(join(dir, rel), "utf8");
    // Static imports only: `import ... from "./x.js"` and bare `import "./x.js"`, not `import(`.
    for (const m of code.matchAll(/(?:^|[;\n}])\s*import\s*(?:[\w${}*,\s]+from\s*)?["']\.\/([^"']+\.js)["']/g)) visit(`assets/${m[1]}`);
  };
  if (start) visit(start);
  return [...seen];
}
const check = (ok, line) => {
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${line}`);
};
const STUDIO_FIRST = 420_000;
for (const [name, dir] of [
  ["studio", join(studio, "dist")],
  ["studio (static)", join(studio, "dist-static")],
]) {
  if (!existsSync(join(dir, "index.html"))) continue;
  const files = readdirSync(join(dir, "assets"));
  const first = firstLoad(dir);
  const firstSize = first.reduce((n, f) => n + gz(join(dir, f)), 0);
  const heavy = first.filter((f) => /rolldown|wasi|compiler|mediabunny/.test(f) || /@rolldown\/browser|instantiateNapiModule/.test(readFileSync(join(dir, f), "utf8")));
  check(firstSize <= STUDIO_FIRST && !heavy.length, `${name}: first load ${kb(firstSize)} gzip in ${first.length} files (budget ${kb(STUDIO_FIRST)})${heavy.length ? `; must not load ${heavy.join(", ")} first` : ""}`);
  const wasm = files.filter((f) => f.endsWith(".wasm"));
  if (name === "studio") {
    check(!wasm.length && !files.some((f) => /rolldown-binding|wasi/.test(f)), `${name}: no browser compiler (${wasm.length} .wasm files)`);
    continue;
  }
  // The lazy parts: the bundler and parser, Solid's compiler, the backend with the muxer.
  const BUDGETS = [
    ["rolldown WASM", /^rolldown-binding\.wasm32-wasi-.*\.wasm$/, 5_000_000],
    ["Solid compiler WASM", /^compiler\.wasm32-wasi-.*\.wasm$/, 2_000_000],
  ];
  for (const [what, re, budget] of BUDGETS) {
    const size = files.filter((f) => re.test(f)).reduce((n, f) => n + gz(join(dir, "assets", f)), 0);
    check(size > 0 && size <= budget, `${name}: ${what} ${kb(size)} gzip, loaded with the first browser project (budget ${kb(budget)})`);
  }
}
process.exit(failed ? 1 : 0);
