// Builds the documentation site into docs/dist: the Markdown pages in docs/, plus pages made
// from the repository itself, so they cannot drift from the code:
//   - reference/api: every export of each entry point, read with the TypeScript compiler (its
//     signature, its doc comment, the members of its interfaces);
//   - reference/cli: the CLI section and the check codes of the package README, and every error
//     code with its hint from src/node/errors.js;
//   - examples: each examples/*/README.md, with a still and a short video of it (--media);
//   - benchmark: bench/results.json, with the machine and the date.
//
//   node docs/build.mjs            # the pages (no rendering; media slots say how to make them)
//   node docs/build.mjs --media    # also renders a still and a small MP4 of every example (needs Chrome)
//
// Every link is relative, so the site works from any base path (GitHub Pages serves it at /reel/).
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import ts from "typescript";
import { REEL_PROMPT } from "../packages/reel/src/shared/prompt.ts";

const docs = dirname(fileURLToPath(import.meta.url));
const root = join(docs, "..");
const pkg = join(root, "packages/reel");
const out = join(docs, "dist");
const media = process.argv.includes("--media");
const REPO = "https://github.com/vie-stack/reel";

// The left-hand navigation: [title, page path without .html] in order, in groups.
const NAV = [
  ["Start", [["Introduction", "index"], ["Getting started", "getting-started"]]],
  [
    "Guides",
    [
      ["Still, sheet and check", "guides/loop"],
      ["Timing and sequences", "guides/timing"],
      ["Text", "guides/text"],
      ["Layout", "guides/layout"],
      ["Audio", "guides/audio"],
      ["Video in video", "guides/video"],
      ["SVG and shapes", "guides/svg"],
      ["Charts", "guides/charts"],
      ["Transitions", "guides/transitions"],
      ["Templates", "guides/templates"],
      ["The studio", "guides/studio"],
      ["Writing with an AI chat", "guides/ai"],
      ["Studio (tiếng Việt)", "guides/studio-vi"],
      ["The preview page", "guides/preview"],
      ["Rendering", "guides/rendering"],
      ["Solid and React", "guides/adapters"],
      ["In a web page", "guides/browser"],
    ],
  ],
  ["Examples", [["Examples", "examples"]]],
  ["Reference", [["API", "reference/api"], ["CLI and codes", "reference/cli"]]],
  ["Project", [["Benchmark", "benchmark"], ["License", "license"]]],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/g, "")
    // A Vietnamese heading keeps its letters, without their marks.
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

/** Markdown to HTML: heading ids, tables that stack on narrow screens, `.md` links to `.html`. */
function markdown(text) {
  const headings = [];
  const used = new Map();
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        let id = slug(html) || "section";
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        if (depth === 2 || depth === 3) headings.push({ depth, id, html });
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${html}</a></h${depth}>\n`;
      },
      table(token) {
        const labels = token.header.map((c) => this.parser.parseInline(c.tokens).replace(/<[^>]+>/g, ""));
        const head = token.header.map((c) => `<th>${this.parser.parseInline(c.tokens)}</th>`).join("");
        const rows = token.rows
          .map(
            (row) =>
              `<tr>${row.map((c, i) => `<td data-label="${esc(labels[i] ?? "")}">${this.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`,
          )
          .join("\n");
        return `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        let h = href;
        if (!/^[a-z]+:/i.test(h) && !h.startsWith("#")) h = h.replace(/\.md(#|$)/, ".html$1");
        return `<a href="${esc(h)}"${title ? ` title="${esc(title)}"` : ""}>${inner}</a>`;
      },
      code({ text: source, lang }) {
        return `<pre><code${lang ? ` class="language-${esc(lang)}"` : ""}>${esc(source)}</code></pre>\n`;
      },
    },
  });
  const html = md.parse(text);
  return { html, headings };
}

/** The title of a page: its first `# ` heading. */
const titleOf = (text) => /^#\s+(.+)$/m.exec(text)?.[1]?.replace(/`/g, "") ?? "reel";

function layout(page, title, body, headings) {
  const depth = page.split("/").length - 1;
  const up = depth ? "../".repeat(depth) : "";
  const nav = NAV.map(
    ([group, items]) =>
      `<p class="group">${esc(group)}</p><ul>${items
        .map(([t, p]) => `<li><a href="${up}${p}.html"${p === page ? ' aria-current="page"' : ""}>${esc(t)}</a></li>`)
        .join("")}</ul>`,
  ).join("");
  const toc = headings.length
    ? `<nav class="toc" aria-label="On this page"><p class="group">On this page</p><ul>${headings
        .map((h) => `<li class="d${h.depth}"><a href="#${h.id}">${h.html.replace(/<a[^>]*>|<\/a>/g, "")}</a></li>`)
        .join("")}</ul></nav>`
    : "";
  return `<!doctype html>
<html lang="${page.endsWith("-vi") ? "vi" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · reel</title>
<meta name="description" content="reel (@js-stack/reel): video as code. Every frame is a function of its number, drawn on the GPU and encoded with WebCodecs.">
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
<header class="top"><a class="brand" href="${up}index.html">reel</a><span class="tag">video as code</span><a class="gh" href="${REPO}">GitHub</a></header>
<div class="shell">
<details class="side" open><summary>Menu</summary><nav aria-label="Pages">${nav}</nav></details>
<main id="main">
${toc ? `<details class="toc-mobile"><summary>On this page</summary>${toc}</details>` : ""}
${body}
<footer><p>reel is under the AGPL-3.0 or a commercial license; the videos you render are yours (<a href="${up}license.html">license</a>). <a href="${REPO}">Source on GitHub</a>. Something wrong on this page? <a href="${REPO}/issues/new/choose">Open an issue</a>.</p></footer>
</main>
${toc ? `<aside class="toc-wide">${toc}</aside>` : ""}
</div>
<script>
// The menu starts closed on narrow screens (it is open in the HTML so the page works without scripts).
if (matchMedia("(max-width: 860px)").matches) document.querySelector("details.side").open = false;
</script>
</body>
</html>
`;
}

function write(page, md) {
  const { html, headings } = markdown(md);
  const file = join(out, `${page}.html`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, layout(page, titleOf(md), html, headings));
  pages.push(page);
}
const pages = [];

/** A README section from `## start` up to the next `## ` heading. */
function section(text, start) {
  const i = text.indexOf(`\n## ${start}`);
  if (i < 0) throw new Error(`docs: no "## ${start}" in the README`);
  const rest = text.slice(i + 1);
  const j = rest.indexOf("\n## ", 4);
  return j < 0 ? rest : rest.slice(0, j);
}

// ---------------------------------------------------------------------------------------------
// Media: a still and a small MP4 of every example, rendered with the CLI (--media only).

const reelBin = join(pkg, "bin/reel.js");
function exampleDirs() {
  const dir = join(root, "examples");
  return readdirSync(dir)
    .filter((n) => statSync(join(dir, n)).isDirectory())
    .map((n) => ({ name: n, dir: join(dir, n), entry: ["scene.ts", "scene.tsx"].find((f) => existsSync(join(dir, n, f))) }))
    .filter((e) => e.entry);
}
const STILL_FRAME = { "title-intro": 75, "poster-list": 120, "trailer-audio": 70, "react-intro": 100, "solid-intro": 100, demo: 180, "video-in-video": 100, "svg-shapes": 150, charts: 180, transitions: 90 };

function renderMedia() {
  const dir = join(out, "media");
  mkdirSync(dir, { recursive: true });
  for (const e of exampleDirs()) {
    const tools = join(e.dir, "tools");
    if (existsSync(tools)) for (const t of readdirSync(tools)) execFileSync(process.execPath, [join(tools, t)], { stdio: "inherit" });
    const entry = join(e.dir, e.entry);
    const frame = String(STILL_FRAME[e.name] ?? 60);
    execFileSync(process.execPath, [reelBin, "still", entry, "--frame", frame, "-o", join(dir, `${e.name}.jpg`), "--no-daemon"], { stdio: "inherit", cwd: root });
    // A small file for the page: 2 Mbit/s keeps a 10 s video near 2.5 MB.
    execFileSync(process.execPath, [reelBin, "render", entry, "-o", join(dir, `${e.name}.mp4`), "--bitrate", "2M", "--audio-bitrate", "96k", "--no-daemon"], {
      stdio: "inherit",
      cwd: root,
    });
  }
  for (const t of ["title", "film", "showcase", "trailer", "stats"]) cpSync(join(pkg, "templates", t, "still.jpg"), join(dir, `template-${t}.jpg`));
}

/** The HTML of an example's media: the video with its still as poster, or a note on how to make it. */
function mediaHtml(name, up, alt) {
  const still = `${up}media/${name}.jpg`;
  if (!existsSync(join(out, "media", `${name}.jpg`))) {
    return `<p class="media-missing">The video of this example is made when the site is built with <code>node docs/build.mjs --media</code> (the published site has it).</p>`;
  }
  return `<figure class="media"><video controls preload="none" playsinline poster="${still}" src="${up}media/${name}.mp4"></video><figcaption>${esc(alt)}</figcaption></figure>`;
}

// ---------------------------------------------------------------------------------------------
// The API reference, from the TypeScript sources.

const ENTRIES = [
  ["@js-stack/reel", "src/index.ts", "The core: compositions, timing, randomness, audio tracks. Imports no renderer, Solid, React or muxer."],
  ["@js-stack/reel/solid", "src/solid.ts", "Write a composition as Solid 2 JSX."],
  ["@js-stack/reel/react", "src/react.ts", "Write a composition as React 19 JSX."],
  ["@js-stack/reel/browser", "src/browser/index.ts", "Preview and render to an MP4 inside a web page."],
  ["@js-stack/reel/layout", "src/layout.ts", "Place nodes by their measured sizes: a text block centered on a poster, items side by side, a label in a badge."],
  ["@js-stack/reel/video", "src/video.ts", "A video clip inside the video, frame-accurate, with its sound."],
  ["@js-stack/reel/svg", "src/svg.ts", "SVG files and strings as images, and vector shapes (path, circle, line)."],
  ["@js-stack/reel/charts", "src/charts.ts", "Bar, line and pie charts that grow in."],
  ["@js-stack/reel/transitions", "src/transitions.ts", "Fades, crossfades, slides and wipes between parts, on the stage."],
  ["@js-stack/reel/solid/transitions", "src/solid/transitions.ts", "`<TransitionSeries>` for Solid."],
  ["@js-stack/reel/react/transitions", "src/react/transitions.ts", "`<TransitionSeries>` for React."],
];

function apiPage() {
  const config = ts.getParsedCommandLineOfConfigFile(join(root, "tsconfig.json"), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} });
  const files = ENTRIES.map(([, f]) => join(pkg, f));
  const program = ts.createProgram(files, { ...config.options, noEmit: true });
  const checker = program.getTypeChecker();
  const flags = ts.TypeFormatFlags.NoTruncation;
  const docOf = (s) => ts.displayPartsToString(s.getDocumentationComment(checker)).trim();
  const ours = (d) => d.getSourceFile().fileName.startsWith(join(pkg, "src"));
  let md = "# API reference\n\nGenerated from the TypeScript sources of each entry point when the site is built: every export, its signature and its doc comment. The guides explain how the pieces fit together.\n\n";
  for (const [name, file, about] of ENTRIES) {
    const sf = program.getSourceFile(join(pkg, file));
    const mod = checker.getSymbolAtLocation(sf);
    const exports = checker.getExportsOfModule(mod).toSorted((a, b) => a.name.localeCompare(b.name));
    md += `## \`${name}\`\n\n${about}\n\n`;
    const values = [];
    const types = [];
    for (const ex of exports) {
      const s = ex.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ex) : ex;
      const d = s.declarations?.[0];
      if (!d) continue;
      (s.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable | ts.SymbolFlags.Class) && !(s.flags & ts.SymbolFlags.Interface) ? values : types).push({ ex, s, d });
    }
    for (const [heading, list] of [["Functions and values", values], ["Types", types]]) {
      if (!list.length) continue;
      md += `### ${heading}\n\n`;
      for (const { ex, s, d } of list) {
        md += `#### \`${ex.name}\`\n\n`;
        const doc = docOf(s);
        if (!ours(d)) {
          md += `${doc ? doc + "\n\n" : ""}From the renderer (\`@js-stack/renderer\`, bundled with reel). Its props and members are listed in the renderer's \`src/node.ts\`; the [stage guide](../guides/text.md) and the README describe the ones a composition uses.\n\n`;
          continue;
        }
        if (s.flags & ts.SymbolFlags.Function) {
          const type = checker.getTypeOfSymbolAtLocation(s, d);
          const sigs = type.getCallSignatures().map((sig) => `function ${ex.name}${checker.signatureToString(sig, undefined, flags)}`);
          md += "```ts\n" + sigs.join("\n") + "\n```\n\n";
        } else if (s.flags & ts.SymbolFlags.Variable) {
          const type = checker.getTypeOfSymbolAtLocation(s, d);
          const props = type.getProperties();
          if (props.length && !type.getCallSignatures().length) {
            md += `${doc ? doc + "\n\n" : ""}| Member | Type |\n| --- | --- |\n`;
            for (const p of props) md += `| \`${p.name}\` | \`${cell(checker.typeToString(checker.getTypeOfSymbolAtLocation(p, d), undefined, flags))}\` |\n`;
            md += "\n";
            continue;
          }
          md += "```ts\nconst " + ex.name + ": " + checker.typeToString(type, undefined, flags) + "\n```\n\n";
        } else if (s.flags & ts.SymbolFlags.Interface) {
          const type = checker.getDeclaredTypeOfSymbol(s);
          const props = type.getProperties().filter((p) => p.declarations?.some(ours));
          if (doc) md += doc + "\n\n";
          if (props.length) {
            md += "| Member | Type | What |\n| --- | --- | --- |\n";
            for (const p of props) {
              const pd = p.declarations[0];
              const optional = p.flags & ts.SymbolFlags.Optional ? "?" : "";
              md += `| \`${p.name}${optional}\` | \`${cell(checker.typeToString(checker.getTypeOfSymbolAtLocation(p, pd), undefined, flags))}\` | ${cell(docOf(p))} |\n`;
            }
            md += "\n";
          }
          const bases = (d.heritageClauses ?? []).flatMap((h) => h.types.map((t) => t.getText()));
          if (bases.length) md += `Also has every member of ${bases.map((b) => `\`${b}\``).join(", ")}.\n\n`;
          continue;
        } else if (s.flags & ts.SymbolFlags.TypeAlias) {
          let text = d.getText().replace(/^export\s+/, "");
          if (text.length > 600) text = text.slice(0, 600) + " …";
          md += "```ts\n" + text + "\n```\n\n";
        }
        if (doc) md += doc + "\n\n";
      }
    }
  }
  return md;
}
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n+/g, " ");

// ---------------------------------------------------------------------------------------------
// The CLI reference, from the README and errors.js.

async function cliPage() {
  const readme = readFileSync(join(pkg, "README.md"), "utf8");
  const { ERROR_CODES } = await import(join(pkg, "src/node/errors.js"));
  const relink = (s) =>
    s
      .replace(/\(#rendering-parallel-software-or-hardware\)/g, "(../guides/rendering.md)")
      .replace(/\(#check-codes\)/g, "(#check-codes)")
      .replace(/\(#error-codes\)/g, "(#error-codes)")
      .replace(/\(#react-js-stackreelreact\)/g, "(../guides/adapters.md)")
      .replace(/\(#solid-js-stackreelsolid\)/g, "(../guides/adapters.md)")
      .replace(/\]\(templates\/[^)]*\)/g, "](../guides/templates.md)");
  const cli = relink(section(readme, "The CLI")).replace(/^## The CLI/, "## Commands and options");
  const errors = relink(section(readme, "Error codes"));
  // Every code of errors.js with its hint: the README's table says when; this one is the source of truth.
  let hints = "\n### Every code and its default hint\n\nFrom `src/node/errors.js`, which the CLI prints when an error has no hint of its own.\n\n| Code | Hint |\n| --- | --- |\n";
  for (const [code, hint] of Object.entries(ERROR_CODES)) hints += `| \`${code}\` | ${cell(hint)} |\n`;
  const checks = relink(section(readme, "Check codes"));
  return `# CLI and codes\n\nThe \`reel\` command, its options, the error codes every command may print, and the problems \`reel check\` reports. Made from the package README and \`src/node/errors.js\` when the site is built.\n\n${cli}\n${errors}${hints}\n${checks}`;
}

// ---------------------------------------------------------------------------------------------
// The benchmark page, from bench/results.json.

function benchmarkPage() {
  const r = JSON.parse(readFileSync(join(root, "bench/results.json"), "utf8"));
  const m = r.machine ?? {};
  const scenes = ["title", "posters", "blur"];
  const about = {
    title: "a title card: text with springs and fades",
    posters: "50 posters (images) sliding in five rows",
    blur: "photos with blurs, one coming into focus",
  };
  let md = `# Benchmark\n\nThe same three 10 s videos (1920 × 1080, 30 fps, 300 frames), each written in reel and in other tools, rendered from the command line to an MP4. The time is the wall time of the whole command, from its start to the file (the median of the runs). Peak memory is the resident memory of the whole process tree. Videos are deleted once measured.\n\n`;
  md += `**Machine**: ${esc(m.cpu ?? "?")}${m.cores ? `, ${m.cores} logical cores` : ""}, ${m.memGB ?? "?"} GB, ${esc(/^(macOS|linux|win)/i.test(m.os ?? "") ? m.os : `macOS ${m.os ?? "?"}`)}, Node ${esc(m.node ?? "?")}${m.chrome ? `, ${esc(m.chrome)}` : ""}. reel at commit \`${esc(m.reel ?? "?")}\`, measured on ${esc(m.date ?? "?")}. Each row carries the date it was measured: the other tools were last measured on the same machine on the date in their rows.\n\n`;
  md += "## Run it yourself\n\n```sh\npnpm install\npnpm bench:reel                 # reel only: prints the table, writes bench/results.json\npnpm bench                       # every tool (each needs its own setup: bench/README.md)\nnode bench/run.mjs --stills      # single frames, cold and warm\n```\n\nThe scenes are in `bench/<tool>/`, the runner in `bench/run.mjs`, and the method and history in [bench/RESULTS.md](" + REPO + "/blob/main/bench/RESULTS.md).\n\n";
  const rows = Object.values(r.renders);
  for (const s of scenes) {
    md += `## ${s[0].toUpperCase() + s.slice(1)}: ${about[s]}\n\n| Tool | Setup | Time | fps | Peak memory | File | Measured |\n| --- | --- | ---: | ---: | ---: | ---: | --- |\n`;
    for (const x of rows.filter((y) => y.scene === s).toSorted((a, b) => a.medianMs - b.medianMs)) {
      md += `| ${x.tool === "reel" ? "**reel**" : esc(x.tool)} | ${cell(esc(x.mode))} | ${(x.medianMs / 1000).toFixed(2)} s | ${x.fps} | ${x.peakMB} MB | ${x.sizeMB} MB | ${x.date ?? ""} |\n`;
    }
    md += "\n";
  }
  const stills = Object.values(r.stills ?? {});
  if (stills.length) {
    md += "## Single frames\n\nOne frame (frame 150) to a PNG. Cold: caches cleared (for reel, its daemon stopped, so the browser starts too). Warm: the same command again (for reel, answered by the daemon the cold run started).\n\n| Scene | Tool | Cold | Warm | Measured |\n| --- | --- | ---: | ---: | --- |\n";
    for (const x of stills.toSorted((a, b) => scenes.indexOf(a.scene) - scenes.indexOf(b.scene) || a.warmMs - b.warmMs)) {
      md += `| ${x.scene} | ${x.tool === "reel" ? "**reel**" : esc(x.tool)} | ${x.coldMs} ms | ${x.warmMs} ms | ${x.date ?? ""} |\n`;
    }
    md += "\n";
  }
  const agents = r.agent?.rows ?? [];
  if (agents.length) {
    md += `## Agent test\n\n${esc(r.agent.about ?? "")}\n\n| Tool | Version | Runs | Wall time (median) | Fixes (median) | Commands (median) | Measured |\n| --- | --- | ---: | ---: | ---: | ---: | --- |\n`;
    for (const x of agents.toSorted((a, b) => a.seconds - b.seconds)) {
      const bold = x.tool === "reel" && x.latest;
      md += `| ${x.tool === "reel" ? "**reel**" : esc(x.tool)} | ${esc(x.version)} | ${x.runs} | ${bold ? `**${x.seconds} s**` : `${x.seconds} s`} | ${x.fixes} | ${x.commands ?? ""} | ${x.date ?? ""} |\n`;
    }
    md += "\n";
  }
  const content = Object.values(r.content ?? {});
  if (content.length) {
    md += "## Clips and charts (reel only)\n\nTwo more 10 s videos at 1080p30 that only reel renders here: `video`, a clip played full size and looped with its sound, and two smaller copies of it at twice and half the speed (each picture decoded in software); `chart`, a bar chart, a donut and a two-line chart growing in (`bench/content.mjs`).\n\n| Scene | Setup | Time | fps | File | Measured |\n| --- | --- | ---: | ---: | ---: | --- |\n";
    for (const x of content) md += `| ${esc(x.scene)} | ${x.mode === "deterministic" ? "`--deterministic`" : "default"} | ${(x.medianMs / 1000).toFixed(2)} s | ${x.fps} | ${x.sizeMB} MB | ${x.date ?? ""} |\n`;
    md += "\n";
  }
  md += "## Notes\n\n- reel's default render shares one browser page between several encoders; `--deterministic` gives each fixed run a fresh page, so the same command writes the same bytes. Both are listed.\n- reel's rows start a new process and browser for every render (`--no-daemon`), as the other tools do, except the warm daemon row: the render after a render in the same folder, which goes to reel's daemon (browser, page and images kept), as when working on a video. Its peak memory includes the daemon's.\n- The encoders differ (OpenH264 or VideoToolbox in reel, x264 or VideoToolbox in the others), so file sizes and quality differ too; RESULTS.md has a quality comparison of reel's two encoders.\n- Numbers from one laptop: run the benchmark on yours.\n";
  return md;
}

// ---------------------------------------------------------------------------------------------
// The examples page.

function examplesPage() {
  let md = "# Examples\n\nSmall projects in [examples/](" + REPO + "/tree/main/examples), each with a README. Run any of them from the repository root: `pnpm reel sheet examples/<name>/scene.ts`, `pnpm reel check …`, `pnpm reel render …`. A browser test runs `reel check` on every example, and each one passes with no problem.\n\n";
  for (const e of exampleDirs()) {
    const readme = readFileSync(join(e.dir, "README.md"), "utf8");
    const title = titleOf(readme);
    const body = readme
      .replace(/^#\s+.+\n/, "")
      .replace(/\]\(\.\.\/([a-z-]+)\/\)/g, "](#$1)")
      // A README's link to a guide (from the example's folder) goes to the guide's page.
      .replace(/\]\(\.\.\/\.\.\/docs\/guides\//g, "](guides/")
      .trim();
    md += `## ${title} {#${e.name}}\n\n<!-- media:${e.name} -->\n\n${body}\n\nSource: [examples/${e.name}/${e.entry}](${REPO}/blob/main/examples/${e.name}/${e.entry}).\n\n`;
  }
  return md;
}

// ---------------------------------------------------------------------------------------------

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (media) renderMedia();
cpSync(join(docs, "style.css"), join(out, "style.css"));

const sources = [];
const walk = (dir) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (p === out) continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".md")) sources.push(relative(docs, p).replace(/\.md$/, ""));
  }
};
walk(docs);

const generated = {
  "reference/api": apiPage(),
  "reference/cli": await cliPage(),
  benchmark: benchmarkPage(),
  examples: examplesPage(),
};

for (const page of [...sources, ...Object.keys(generated)]) {
  let md = generated[page] ?? readFileSync(join(docs, `${page}.md`), "utf8");
  const up = "../".repeat(page.split("/").length - 1);
  // Explicit heading ids ({#id}) become anchors the examples page links to.
  md = md.replace(/^(#{2,3} .+?) \{#([a-z0-9-]+)\}$/gm, (_, h, id) => `${h}\n<a id="${id}"></a>`);
  // The standard prompt, from its one source (the studio's Ask AI panel sends the same text).
  if (md.includes("<!-- reel:prompt -->")) md = md.replace("<!-- reel:prompt -->", `\`\`\`\`text\n${REEL_PROMPT}\n\`\`\`\``);
  md = md.replace(/<!-- media:([a-z-]+) -->/g, (_, name) => {
    if (name === "templates") {
      if (!existsSync(join(out, "media", "template-title.jpg"))) return "";
      return `<div class="stills">${["title", "film", "showcase", "trailer", "stats"].map((t) => `<figure><img src="${up}media/template-${t}.jpg" alt="A frame of the ${t} template" loading="lazy"><figcaption>${t}</figcaption></figure>`).join("")}</div>`;
    }
    return mediaHtml(name, up, name === "demo" ? "The demo in examples/demo: 27 s, made with reel (sound on)." : `A render of examples/${name}.`);
  });
  write(page, md);
}

// Every page in the navigation must exist, and every relative link must point at a page.
const missing = NAV.flatMap(([, items]) => items.map(([, p]) => p)).filter((p) => !pages.includes(p));
if (missing.length) throw new Error(`docs: pages in the navigation but not built: ${missing.join(", ")}`);
for (const page of pages) {
  const html = readFileSync(join(out, `${page}.html`), "utf8");
  for (const [, href] of html.matchAll(/href="([^"#:]+\.html)(#[^"]*)?"/g)) {
    const target = join(dirname(join(out, page)), href);
    if (!existsSync(target)) throw new Error(`docs: ${page}.html links to ${href}, which is not built`);
  }
}
console.log(`docs: ${pages.length} pages in ${relative(root, out)}${media ? " (with media)" : ""}`);
