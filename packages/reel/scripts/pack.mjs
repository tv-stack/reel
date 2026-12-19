// Builds the folder that is published to npm: packages/reel/.pack (`pnpm pack:reel`).
//
// In this repository reel runs from its TypeScript source (Node strips the types). A published
// package cannot: Node does not strip types under node_modules, and @js-stack/renderer is not on
// npm. So the folder holds:
//   - bin/, src/, templates/, skills/, README.md, LICENSE (AGPL-3.0), COMMERCIAL-LICENSE.md,
//     CHANGELOG.md as they are; src/ keeps its
//     .ts files because the page code (the runtime, the stage, the adapters) is bundled from them
//     with rolldown for every composition, as in the repository;
//   - a .js file next to every .ts file Node runs (src/node, src/shared), with `.ts` imports
//     rewritten to `.js`, and bin/reel.js pointing at cli.js;
//   - vendor/renderer/src: the renderer's TypeScript source, which the bundler finds there;
//   - dist/: the public entries bundled to JavaScript (the renderer inlined), for other bundlers
//     and for Node (`import { interpolate } from "@js-stack/reel"`);
//   - studio/: the built editor `reel studio` serves (apps/studio/dist, from `pnpm build:studio`);
//   - types/: their declarations;
//   - package.json with the exports pointing at dist/ and types/.
//
//   node packages/reel/scripts/pack.mjs           # build .pack
//   npm pack --dry-run ./packages/reel/.pack      # what would be published, and its size
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { build } from "rolldown";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(pkgRoot, "../..");
const out = join(pkgRoot, ".pack");
const stack = process.env.REEL_STACK_DIR ?? join(repo, ".stack");
const renderer = join(stack, "packages/renderer/src");
const focus = join(stack, "packages/focus/src");
if (!existsSync(join(renderer, "index.ts"))) throw new Error(`pack: the renderer's source is not in ${renderer} (run pnpm stack)`);

const studio = join(repo, "apps/studio/dist");
if (!existsSync(join(studio, "index.html"))) throw new Error("pack: the studio is not built (run pnpm build:studio)");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. The files as they are.
for (const name of ["bin", "src", "templates", "skills", "README.md"]) cpSync(join(pkgRoot, name), join(out, name), { recursive: true });
cpSync(join(repo, "LICENSE"), join(out, "LICENSE"));
cpSync(join(repo, "COMMERCIAL-LICENSE.md"), join(out, "COMMERCIAL-LICENSE.md"));
if (existsSync(join(pkgRoot, "CHANGELOG.md"))) cpSync(join(pkgRoot, "CHANGELOG.md"), join(out, "CHANGELOG.md"));
cpSync(studio, join(out, "studio"), { recursive: true });
cpSync(renderer, join(out, "vendor/renderer/src"), { recursive: true });

// 2. JavaScript next to the TypeScript that Node runs.
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
let transpiled = 0;
for (const dir of ["src/node", "src/shared"]) {
  for (const file of files(join(out, dir)).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))) {
    const { outputText, diagnostics } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2023,
        verbatimModuleSyntax: true,
        rewriteRelativeImportExtensions: true,
      },
    });
    if (diagnostics?.length) throw new Error(`pack: ${relative(out, file)}: ${ts.flattenDiagnosticMessageText(diagnostics[0].messageText, "\n")}`);
    writeFileSync(file.replace(/\.ts$/, ".js"), outputText);
    transpiled++;
  }
}
const bin = join(out, "bin/reel.js");
writeFileSync(bin, readFileSync(bin, "utf8").replaceAll("../src/node/cli.ts", "../src/node/cli.js"));
// Nothing Node loads may still import a .ts file.
for (const file of [...files(join(out, "src/node")), ...files(join(out, "src/shared")), bin].filter((f) => f.endsWith(".js"))) {
  const left = /(?:from\s+|import\()\s*["'](\.[^"']*\.ts)["']/.exec(readFileSync(file, "utf8"));
  if (left) throw new Error(`pack: ${relative(out, file)} still imports ${left[1]}`);
}

// 3. The public entries as JavaScript, the renderer inlined.
const entries = {
  index: "src/index.ts",
  browser: "src/browser/index.ts",
  layout: "src/layout.ts",
  video: "src/video.ts",
  svg: "src/svg.ts",
  charts: "src/charts.ts",
  schema: "src/schema.ts",
  transitions: "src/transitions.ts",
  solid: "src/solid.ts",
  "solid/jsx-runtime": "src/solid/jsx-runtime.ts",
  "solid/transitions": "src/solid/transitions.ts",
  react: "src/react.ts",
  "react/jsx-runtime": "src/react/jsx-runtime.ts",
  "react/jsx-dev-runtime": "src/react/jsx-dev-runtime.ts",
  "react/transitions": "src/react/transitions.ts",
};
const peers = ["solid-js", "@solidjs/universal", "react", "react-reconciler", "scheduler", "mediabunny"];
await build({
  input: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, join(pkgRoot, v)])),
  platform: "browser",
  external: (id) => peers.some((p) => id === p || id.startsWith(`${p}/`)),
  resolve: {
    alias: {
      "@js-stack/renderer/solid/jsx-runtime": join(renderer, "solid/jsx-runtime.ts"),
      "@js-stack/renderer/solid": join(renderer, "solid.ts"),
      "@js-stack/renderer/resize": join(renderer, "resize.ts"),
      "@js-stack/renderer": join(renderer, "index.ts"),
    },
  },
  logLevel: "warn",
  output: { dir: join(out, "dist"), format: "esm", entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js" },
});

// 4. Declarations. They are emitted from the repository's sources with the renderer's (and the
// focus package's, whose types the renderer's Solid binding uses) beside them, then the bare
// imports of those packages are made relative.
const tmp = join(pkgRoot, ".pack-types");
rmSync(tmp, { recursive: true, force: true });
const config = {
  extends: join(repo, "tsconfig.base.json"),
  compilerOptions: {
    declaration: true,
    emitDeclarationOnly: true,
    noEmit: false,
    outDir: tmp,
    rootDir: repo,
    jsx: "preserve",
    jsxImportSource: "@js-stack/reel/solid",
    paths: {
      "@js-stack/reel": [join(pkgRoot, "src/index.ts")],
      "@js-stack/reel/*": [join(pkgRoot, "src/*.ts")],
      "@js-stack/renderer": [join(renderer, "index.ts")],
      "@js-stack/renderer/solid": [join(renderer, "solid.ts")],
      "@js-stack/renderer/solid/jsx-runtime": [join(renderer, "solid/jsx-runtime.ts")],
      "@js-stack/renderer/resize": [join(renderer, "resize.ts")],
      "@vie-stack/focus": [join(focus, "index.ts")],
      "solid-js": [join(pkgRoot, "node_modules/solid-js")],
      "@solidjs/universal": [join(pkgRoot, "node_modules/@solidjs/universal")],
    },
  },
  files: Object.values(entries).map((e) => join(pkgRoot, e)),
};
const configFile = join(pkgRoot, ".pack-tsconfig.json");
writeFileSync(configFile, JSON.stringify(config, null, 2));
try {
  const parsed = ts.getParsedCommandLineOfConfigFile(configFile, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(String(d.messageText)); } });
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const result = program.emit();
  const errors = ts.getPreEmitDiagnostics(program).concat(result.diagnostics).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(`pack: declarations: ${ts.formatDiagnostics(errors.slice(0, 5), { getCanonicalFileName: (f) => f, getCurrentDirectory: () => repo, getNewLine: () => "\n" })}`);
} finally {
  rmSync(configFile, { force: true });
}
const types = join(out, "types");
mkdirSync(types, { recursive: true });
const placed = {
  reel: join(tmp, relative(repo, join(pkgRoot, "src"))),
  renderer: join(tmp, relative(repo, renderer)),
  focus: join(tmp, relative(repo, focus)),
};
renameSync(placed.reel, join(types, "reel"));
if (existsSync(placed.renderer)) renameSync(placed.renderer, join(types, "renderer"));
if (existsSync(placed.focus)) renameSync(placed.focus, join(types, "focus"));
rmSync(tmp, { recursive: true, force: true });
const bare = {
  "@js-stack/renderer/solid/jsx-runtime": "renderer/solid/jsx-runtime.js",
  "@js-stack/renderer/solid": "renderer/solid.js",
  "@js-stack/renderer/resize": "renderer/resize.js",
  "@js-stack/renderer": "renderer/index.js",
  "@vie-stack/focus": "focus/index.js",
  "@js-stack/reel/solid": "reel/solid.js",
  "@js-stack/reel/layout": "reel/layout.js",
  "@js-stack/reel/react": "reel/react.js",
  "@js-stack/reel": "reel/index.js",
};
for (const file of files(types).filter((f) => f.endsWith(".d.ts"))) {
  let text = readFileSync(file, "utf8");
  // `.ts` specifiers that declarations keep become `.js`, which TypeScript maps to the .d.ts.
  text = text.replace(/(from\s+|import\()(["'])(\.[^"']*)\.tsx?\2/g, "$1$2$3.js$2");
  for (const [name, target] of Object.entries(bare)) {
    let to = relative(dirname(file), join(types, target));
    if (!to.startsWith(".")) to = `./${to}`;
    text = text.replace(new RegExp(`(from\\s+|import\\()(["'])${name.replace(/[/.]/g, "\\$&")}\\2`, "g"), `$1$2${to}$2`);
  }
  // The renderer's source imports without extensions ("./node"), which projects on Node's module
  // resolution reject in declarations: give each its file, or its folder's index.
  text = text.replace(/(from\s+|import\()(["'])(\.\.?\/[^"']*?)\2/g, (m, lead, q, spec) => {
    if (/\.(?:js|d\.ts)$/.test(spec)) return m;
    const base = join(dirname(file), spec);
    if (existsSync(`${base}.d.ts`)) return `${lead}${q}${spec}.js${q}`;
    if (existsSync(join(base, "index.d.ts"))) return `${lead}${q}${spec}/index.js${q}`;
    throw new Error(`pack: ${relative(types, file)} imports ${spec}, which has no declaration`);
  });
  writeFileSync(file, text);
}

// 5. package.json: the published exports.
const source = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8"));
const typesOf = (entry) => `./types/reel/${entry.replace(/^src\//, "").replace(/\.ts$/, ".d.ts")}`;
const exportsMap = Object.fromEntries(
  Object.entries(entries).map(([name, entry]) => [name === "index" ? "." : `./${name}`, { types: typesOf(entry), default: `./dist/${name}.js` }]),
);
exportsMap["./package.json"] = "./package.json";
const { devDependencies: _dev, scripts: _scripts, ...kept } = source;
const manifest = {
  ...kept,
  main: "./dist/index.js",
  types: typesOf(entries.index),
  exports: exportsMap,
};
writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const size = files(out).reduce((n, f) => n + statSync(f).size, 0);
console.log(`pack: ${relative(repo, out)} (${files(out).length} files, ${(size / 1e6).toFixed(2)} MB unpacked; ${transpiled} files transpiled for Node)`);
