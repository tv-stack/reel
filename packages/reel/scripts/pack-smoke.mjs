// Installs the package that `pnpm pack:reel` built (packages/reel/.pack) as a user would, from its
// tarball into an empty folder, and uses it: a still, a check and a short render of the title
// example, from the folder that installed it and from a folder with no package.json; then an
// import of the core in Node. Run after pack.mjs; it needs npm, the network and a Chrome.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(pkgRoot, "../..");
const pack = join(pkgRoot, ".pack");
if (!existsSync(join(pack, "package.json"))) throw new Error("pack-smoke: run `pnpm pack:reel` first");

const dir = mkdtempSync(join(tmpdir(), "reel-pack-smoke-"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
try {
  run("npm", ["pack", pack, "--pack-destination", dir], repo);
  const tarball = join(dir, readdirSync(dir).find((f) => f.endsWith(".tgz")));
  const project = join(dir, "project");
  mkdirSync(project);
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "smoke", private: true, type: "module" }));
  run("npm", ["install", "--no-audit", "--no-fund", tarball], project);
  const reel = join(project, "node_modules/.bin/reel");
  const scene = join(repo, "examples/title-intro/scene.ts");

  // In the project that installed it.
  cpSync(scene, join(project, "scene.ts"));
  run(reel, ["still", "scene.ts", "--frame", "60", "-o", "f.png", "--no-daemon"], project);
  if (!(statSync(join(project, "f.png")).size > 1000)) throw new Error("pack-smoke: the still is empty");
  const check = JSON.parse(run(reel, ["check", "scene.ts", "--no-daemon", "--json"], project));
  if (!check.ok || check.problems.length) throw new Error(`pack-smoke: reel check: ${JSON.stringify(check)}`);
  // The render goes to the folder's daemon (started here), as it does for users; then stop it.
  try {
    const render = JSON.parse(run(reel, ["render", "scene.ts", "-o", "v.mp4", "--frames", "0:60", "--json"], project));
    if (!render.ok || render.report.frames !== 60) throw new Error(`pack-smoke: reel render: ${JSON.stringify(render)}`);
  } finally {
    run(reel, ["stop"], project);
  }

  // The studio, served from the package's own copy of the app.
  const studio = spawn(reel, ["studio", "scene.ts", "--port", "0"], { cwd: project, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const url = await new Promise((resolve, reject) => {
      let out = "";
      studio.stdout.on("data", (d) => {
        out += d;
        const found = /http:\/\/[\d.]+:\d+\//.exec(out);
        if (found) resolve(found[0]);
      });
      studio.on("exit", (code) => reject(new Error(`pack-smoke: reel studio exited (${code}): ${out}`)));
    });
    const page = await (await fetch(url)).text();
    const script = /src="([^"]+\.js)"/.exec(page)?.[1];
    if (!page.includes("<title>Reel Studio</title>") || !script || !(await fetch(new URL(script, url))).ok) throw new Error(`pack-smoke: reel studio did not serve the app: ${page.slice(0, 300)}`);
  } finally {
    studio.removeAllListeners("exit");
    studio.kill();
  }

  // In a folder with no package.json: @js-stack/reel resolves to the CLI's own copy.
  const loose = join(dir, "loose");
  mkdirSync(loose);
  cpSync(scene, join(loose, "scene.ts"));
  run(reel, ["still", "scene.ts", "--frame", "30", "-o", "f.png", "--no-daemon"], loose);

  // The film template, which imports @js-stack/reel/layout, checked with its sheet in one call.
  const film = join(dir, "film");
  run(reel, ["init", film, "--template", "film"], dir);
  const filmCheck = JSON.parse(run(reel, ["check", "scene.ts", "--sheet", "--no-daemon", "--json"], film));
  if (!filmCheck.ok || filmCheck.problems.length || !existsSync(join(film, filmCheck.sheet.output))) {
    throw new Error(`pack-smoke: film check --sheet: ${JSON.stringify(filmCheck)}`);
  }

  // The layout entry in Node, from dist/.
  const placed = run("node", ["--input-type=module", "-e", 'import { row } from "@js-stack/reel/layout"; console.log(row(null, [{ w: 10, h: 4 }, { w: 5, h: 8 }], { gap: 2 }).w);'], project).trim();
  if (placed !== "17") throw new Error(`pack-smoke: row gave ${placed}`);

  // The core in Node, from dist/.
  const value = run("node", ["--input-type=module", "-e", 'import { interpolate } from "@js-stack/reel"; console.log(interpolate(5, [0, 10], [0, 1]));'], project).trim();
  if (value !== "0.5") throw new Error(`pack-smoke: interpolate gave ${value}`);
  console.log(`pack-smoke: installed ${tarball.split("/").pop()}; still, check, render, the studio, the film template and imports work`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
