// The agent test: three fresh Claude agents at once, each in its own folder with only the poster,
// the documentation (the docs site's pages and the package README) and the skill, and the same
// brief (brief.md). Each logs its commands in LOG.md with start and end times. Run from the repo
// root; it needs Claude Code (`claude`, or --claude <binary>) and a Chrome for reel.
//
//   node bench/agent/run.mjs --label phase5 [--runs 3] [--out dir] [--claude path]
//
// Each run's folder is printed; copy its intro.ts and LOG.md to bench/agent/reel-<label>-<n>/ and
// a frame at 5 s (`./reel still intro.ts --frame 150 -o ...`) to reel-<label>-<n>.jpg.
import { spawn } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const { values } = parseArgs({
  options: {
    label: { type: "string", default: "run" },
    runs: { type: "string", default: "3" },
    out: { type: "string" },
    claude: { type: "string", default: process.env.CLAUDE_BIN ?? "claude" },
  },
});
const out = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), "reel-agent-"));
const brief = readFileSync(join(here, "brief.md"), "utf8");

/** A folder with what an agent outside the repository has: the poster, the docs, the skill, the CLI. */
function prepare(dir) {
  mkdirSync(join(dir, "public"), { recursive: true });
  cpSync(join(here, "reel/public/poster.jpg"), join(dir, "public/poster.jpg"));
  mkdirSync(join(dir, "docs/guides"), { recursive: true });
  cpSync(join(repo, "docs/getting-started.md"), join(dir, "docs/getting-started.md"));
  for (const f of readdirSync(join(repo, "docs/guides"))) cpSync(join(repo, "docs/guides", f), join(dir, "docs/guides", f));
  // The site's API and CLI references are built from the package README.
  cpSync(join(repo, "packages/reel/README.md"), join(dir, "docs/reference.md"));
  cpSync(join(repo, "packages/reel/skills/reel"), join(dir, ".claude/skills/reel"), { recursive: true });
  const bin = join(dir, "reel");
  writeFileSync(bin, `#!/bin/sh\nexec node ${JSON.stringify(join(repo, "packages/reel/bin/reel.js"))} "$@"\n`);
  chmodSync(bin, 0o755);
}

function runAgent(dir) {
  return new Promise((resolvePromise) => {
    const t0 = Date.now();
    const child = spawn(values.claude, ["-p", brief, "--output-format", "json", "--dangerously-skip-permissions"], {
      cwd: dir,
      stdio: ["ignore", "pipe", "inherit"],
    });
    let stdout = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.on("close", (code) => {
      const seconds = (Date.now() - t0) / 1000;
      writeFileSync(join(dir, "agent.json"), stdout);
      resolvePromise({ dir, code, seconds });
    });
  });
}

const dirs = Array.from({ length: Number(values.runs) }, (_, i) => join(out, `reel-${values.label}-${i + 1}`));
for (const d of dirs) prepare(d);
const results = await Promise.all(dirs.map(runAgent));
for (const r of results) {
  let log = "";
  try {
    log = readFileSync(join(r.dir, "LOG.md"), "utf8");
  } catch {
    // No log: the agent stopped early; its agent.json says why.
  }
  const start = Number(/^start: (\d+)/m.exec(log)?.[1]);
  const end = Number(/^end: (\d+)/m.exec(log)?.[1]);
  console.log(`${r.dir}: exit ${r.code}, process ${r.seconds.toFixed(0)} s, logged ${end - start} s`);
}
