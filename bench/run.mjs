// The bench: renders the three scenes with every tool, 3 runs each, and records the median
// wall time, frames per second, peak memory (RSS of the whole process tree) and file size.
// Videos are deleted as soon as they are measured. Results merge into bench/results.json and
// the table of bench/RESULTS.md is rewritten from it.
//
//   node bench/run.mjs                       # everything (about 25 minutes)
//   node bench/run.mjs --tool reel --scene blur --runs 3
//   node bench/run.mjs --stills              # single-frame stills only (cold and warm)
//   node bench/run.mjs --table               # only rewrite the table from results.json
//
// One browser for every browser-based tool: REEL_CHROME, else Playwright's headless shell.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { availableParallelism, cpus, homedir, platform, release, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { request, socketPath } from "../packages/reel/src/node/client.js";

const bench = dirname(fileURLToPath(import.meta.url));
const root = join(bench, "..");
const out = join(bench, "out");
const resultsFile = join(bench, "results.json");
const FRAMES = 300;
const STILL_FRAME = 150;

const { values } = parseArgs({
  options: {
    tool: { type: "string", multiple: true },
    scene: { type: "string", multiple: true },
    runs: { type: "string", default: "3" },
    stills: { type: "boolean" },
    table: { type: "boolean" },
    keep: { type: "boolean" },
  },
});

function findChrome() {
  if (process.env.REEL_CHROME) return process.env.REEL_CHROME;
  const cache = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  const shell = existsSync(cache) && readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).toSorted().pop();
  if (!shell) throw new Error("bench: set REEL_CHROME to a Chrome or Chromium binary");
  const dir = join(cache, shell);
  const sub = readdirSync(dir).find((d) => d.startsWith("chrome-headless-shell"));
  return join(dir, sub, "chrome-headless-shell");
}

const SCENES = ["title", "posters", "blur"];
const reelBin = join(root, "packages/reel/bin/reel.js");
const ffBin = join(bench, "fframes/bin/bench-fframes");

/** Every configuration: how to render a scene to `file`, and how to clear its caches. */
function configs(chrome) {
  // reel's default (software: one page, an encoder per run, 5 runs for 10 s on 8 cores), the
  // same with --deterministic (fixed runs, each in a fresh page: 2 for 10 s), and hardware. Each
  // in a process of its own (--no-daemon: a new browser every time, as the other tools), and the
  // default once more through a warm daemon (a render after a render, as while working).
  const reel = (accel, deterministic = false) => ({
    tool: "reel",
    mode:
      accel === "hw"
        ? "hw (WebCodecs, VideoToolbox, 1 encoder)"
        : deterministic
          ? "sw --deterministic (WebCodecs, OpenH264, a fresh page per 5 s)"
          : "sw (WebCodecs, OpenH264, one page, an encoder per 2 s up to 3/4 of the cores)",
    encode: accel,
    cwd: join(bench, "reel"),
    render: (s, file) => [
      "node",
      [reelBin, "render", `scenes/${s}.ts`, "-o", file, `--${accel}`, "--chrome", chrome, "--no-daemon", ...(deterministic ? ["--deterministic"] : [])],
    ],
  });
  const reelCwd = join(bench, "reel");
  const daemonPid = async () => (await request(socketPath(reelCwd, chrome), { cmd: "ping" }).catch(() => null))?.result?.pid;
  const reelWarm = {
    tool: "reel",
    mode: "sw, warm daemon (the render after a render: browser, page and images kept)",
    encode: "sw-warm",
    warm: true,
    cwd: reelCwd,
    render: (s, file) => ["node", [reelBin, "render", `scenes/${s}.ts`, "-o", file, "--chrome", chrome]],
    // One render first, not measured: it starts the daemon and sets the scene up in its page.
    prepare: (s, file) => execFileSync("node", [reelBin, "render", `scenes/${s}.ts`, "-o", file, "--chrome", chrome], { cwd: reelCwd }),
    // The daemon is not a child of the command: its memory is added to the command's.
    extraPids: async () => [await daemonPid()].filter(Boolean),
    done: () => execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd: reelCwd }),
  };
  const remotion = (hw) => ({
    tool: "remotion",
    mode: hw ? "hw (VideoToolbox)" : "sw (x264, CRF 18)",
    encode: hw ? "hw" : "sw",
    cwd: join(bench, "remotion"),
    render: (s, file) => [
      "node_modules/.bin/remotion",
      ["render", "src/index.ts", s, file, `--browser-executable=${chrome}`, "--log=error", ...(hw ? ["--hardware-acceleration=required"] : [])],
    ],
  });
  const fframes = (renderer, hw) => ({
    tool: "fframes",
    mode: `${hw ? "hw (VideoToolbox)" : "sw (x264, CRF 18)"}, ${renderer === "gpu" ? "Skia on Metal" : "CPU renderer"}`,
    encode: hw ? "hw" : "sw",
    cwd: join(bench, "fframes"),
    env: (s) => ({ BENCH_SCENE: s, BENCH_ENCODER: hw ? "h264_videotoolbox" : "libx264" }),
    render: (s, file) => [ffBin, ["render", "--renderer", renderer, "-o", file]],
  });
  return [
    reel("hw"),
    reel("sw"),
    reel("sw", true),
    reelWarm,
    remotion(false),
    remotion(true),
    {
      tool: "revideo",
      mode: "sw (ffmpeg exporter, x264)",
      encode: "sw",
      cwd: join(bench, "revideo"),
      env: () => ({ REEL_CHROME: chrome, DISABLE_TELEMETRY: "true" }),
      render: (s, file) => ["node", ["render.mjs", s, file]],
    },
    fframes("cpu", false),
    fframes("gpu", false),
    fframes("gpu", true),
  ];
}

/** Runs a command, sampling the RSS of its process tree (and of `extra` trees); resolves wall ms and peak MB. */
function measure(cmd, args, { cwd, env, extra = [] }) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    let peak = 0;
    const sample = () => {
      let ps;
      try {
        ps = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" });
      } catch {
        return;
      }
      const kids = new Map();
      const rss = new Map();
      for (const line of ps.trim().split("\n")) {
        const [pid, ppid, kb] = line.trim().split(/\s+/).map(Number);
        rss.set(pid, kb);
        if (!kids.has(ppid)) kids.set(ppid, []);
        kids.get(ppid).push(pid);
      }
      let sum = 0;
      const stack = [child.pid, ...extra];
      while (stack.length) {
        const p = stack.pop();
        sum += rss.get(p) ?? 0;
        stack.push(...(kids.get(p) ?? []));
      }
      peak = Math.max(peak, sum);
    };
    const timer = setInterval(sample, 100);
    child.on("error", reject);
    child.on("close", (code) => {
      clearInterval(timer);
      const ms = performance.now() - t0;
      if (code !== 0) reject(new Error(`${cmd} ${args.join(" ")} exited ${code}\n${log.slice(-2000)}`));
      else resolve({ ms, peakMB: Math.round(peak / 1024), log });
    });
  });
}

const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

function load() {
  return existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, "utf8")) : { renders: {}, stills: {}, machine: null };
}
function save(results) {
  writeFileSync(resultsFile, JSON.stringify(results, null, 2) + "\n");
}

function machine(chrome) {
  const sh = (c, a) => {
    try {
      return execFileSync(c, a, { encoding: "utf8" }).trim();
    } catch {
      return "?";
    }
  };
  const mac = process.platform === "darwin";
  return {
    cpu: mac ? sh("sysctl", ["-n", "machdep.cpu.brand_string"]) : (cpus()[0]?.model ?? "?"),
    cores: availableParallelism(),
    memGB: Math.round(totalmem() / 2 ** 30),
    os: mac ? `macOS ${sh("sw_vers", ["-productVersion"])}` : `${platform()} ${release()}`,
    node: process.version,
    chrome: sh(chrome, ["--version"]),
    reel: sh("git", ["-C", root, "rev-parse", "--short", "HEAD"]),
    date: new Date().toISOString().slice(0, 10),
  };
}

/** Removes the video and whatever a tool leaves next to it. */
function removeOutput(file) {
  const base = file.replace(/\.mp4$/, "");
  for (const f of readdirSync(out)) {
    const p = join(out, f);
    if (p === file || p.startsWith(`${base}-`)) rmSync(p, { force: true });
  }
}

async function renders(results, chrome) {
  const runs = Number(values.runs);
  // A render goes to reel's daemon when one runs: stop it, so every render starts its own browser.
  execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd: join(bench, "reel") });
  for (const c of configs(chrome)) {
    if (values.tool && !values.tool.includes(c.tool)) continue;
    for (const s of SCENES) {
      if (values.scene && !values.scene.includes(s)) continue;
      const key = `${c.tool}|${c.mode}|${s}`;
      const times = [];
      const peaks = [];
      let size = 0;
      for (let i = 0; i < runs; i++) {
        const file = join(out, `${c.tool}-${s}-${c.encode}.mp4`);
        const [cmd, args] = c.render(s, file);
        if (i === 0) c.prepare?.(s, file);
        const extra = (await c.extraPids?.()) ?? [];
        const r = await measure(cmd, args, { cwd: c.cwd, env: c.env?.(s), extra });
        size = statSync(file).size;
        times.push(r.ms);
        peaks.push(r.peakMB);
        if (!values.keep) removeOutput(file);
        process.stdout.write(`${key} run ${i + 1}: ${(r.ms / 1000).toFixed(2)} s, ${r.peakMB} MB, ${(size / 1e6).toFixed(1)} MB file\n`);
      }
      results.renders[key] = {
        tool: c.tool,
        mode: c.mode,
        scene: s,
        runs: times.map((t) => Math.round(t)),
        medianMs: Math.round(median(times)),
        fps: Math.round((FRAMES / median(times)) * 1000 * 10) / 10,
        peakMB: median(peaks),
        sizeMB: Math.round(size / 1e5) / 10,
        ...(c.warm ? { warm: true } : {}),
        date: new Date().toISOString().slice(0, 10),
      };
      save(results);
      // A daemon keeps every composition it opened: stop it, so each scene's memory is its own.
      c.done?.();
    }
  }
}

/**
 * Single-frame stills: cold (caches cleared) then warm (the same command again). reel's cold run
 * also stops its daemon first, so it includes starting the browser; its warm runs go to the
 * daemon that the cold run started, which is how `reel still` is used while writing a video.
 */
async function stills(results, chrome) {
  const png = (tool, s) => join(out, `${tool}-${s}-${STILL_FRAME}.png`);
  const tools = [
    {
      tool: "reel",
      cwd: join(bench, "reel"),
      clear: () => {
        execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd: join(bench, "reel") });
        rmSync(join(bench, "reel/.reel"), { recursive: true, force: true });
      },
      done: () => execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd: join(bench, "reel") }),
      cmd: (s) => ["node", [reelBin, "still", `scenes/${s}.ts`, "--frame", String(STILL_FRAME), "-o", png("reel", s), "--chrome", chrome]],
    },
    {
      tool: "remotion",
      cwd: join(bench, "remotion"),
      clear: () => rmSync(join(bench, "remotion/node_modules/.cache"), { recursive: true, force: true }),
      cmd: (s) => [
        "node_modules/.bin/remotion",
        ["still", "src/index.ts", s, png("remotion", s), `--frame=${STILL_FRAME}`, `--browser-executable=${chrome}`, "--log=error"],
      ],
    },
    {
      tool: "fframes",
      cwd: join(bench, "fframes"),
      clear: () => {},
      env: (s) => ({ BENCH_SCENE: s }),
      cmd: () => [ffBin, ["frame", String(STILL_FRAME), "-o", join(out, "fframes-frames")]],
    },
  ];
  for (const t of tools) {
    if (values.tool && !values.tool.includes(t.tool)) continue;
    for (const s of SCENES) {
      if (values.scene && !values.scene.includes(s)) continue;
      t.clear();
      const [cmd, args] = t.cmd(s);
      const cold = await measure(cmd, args, { cwd: t.cwd, env: t.env?.(s) });
      const warm = [];
      for (let i = 0; i < 3; i++) warm.push((await measure(cmd, args, { cwd: t.cwd, env: t.env?.(s) })).ms);
      results.stills[`${t.tool}|${s}`] = {
        tool: t.tool,
        scene: s,
        coldMs: Math.round(cold.ms),
        warmMs: Math.round(median(warm)),
        date: new Date().toISOString().slice(0, 10),
      };
      process.stdout.write(`${t.tool} still ${s}: cold ${Math.round(cold.ms)} ms, warm ${Math.round(median(warm))} ms\n`);
      save(results);
    }
    t.done?.();
  }
}

function table(results) {
  const rows = Object.values(results.renders);
  const order = ["reel", "remotion", "revideo", "fframes"];
  rows.sort((a, b) => SCENES.indexOf(a.scene) - SCENES.indexOf(b.scene) || order.indexOf(a.tool) - order.indexOf(b.tool));
  // Against reel's best from a cold start (a new process), as the other tools are measured.
  const best = (tool, scene) =>
    Math.min(...rows.filter((r) => r.tool === tool && r.scene === scene && !r.warm).map((r) => r.medianMs));
  const lines = [
    "| Scene | Tool | Encode / backend | Time to MP4 (median of the runs) | fps | Peak memory | File size | reel's best is |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const r of rows) {
    const speedup = r.tool === "reel" ? "" : `${(r.medianMs / best("reel", r.scene)).toFixed(1)}x faster`;
    lines.push(
      `| ${r.scene} | ${r.tool} | ${r.mode} | ${(r.medianMs / 1000).toFixed(2)} s | ${r.fps} | ${r.peakMB} MB | ${r.sizeMB} MB | ${speedup} |`,
    );
  }
  const stillRows = Object.values(results.stills);
  if (stillRows.length) {
    lines.push("", "| Scene | Tool | Still, cold | Still, warm (median of 3) |", "| --- | --- | ---: | ---: |");
    stillRows.sort((a, b) => SCENES.indexOf(a.scene) - SCENES.indexOf(b.scene) || order.indexOf(a.tool) - order.indexOf(b.tool));
    for (const r of stillRows) lines.push(`| ${r.scene} | ${r.tool} | ${r.coldMs} ms | ${r.warmMs} ms |`);
  }
  const m = results.machine;
  if (m) {
    const os = /^(macOS|linux|win)/i.test(m.os) ? m.os : `macOS ${m.os}`;
    lines.push("", `Machine: ${m.cpu}${m.cores ? ` (${m.cores} cores)` : ""}, ${m.memGB} GB, ${os}, Node ${m.node}${m.chrome ? `, ${m.chrome}` : ""}${m.date ? `; reel rows of ${m.date}` : ""}.`);
  }
  const md = join(bench, "RESULTS.md");
  const text = existsSync(md) ? readFileSync(md, "utf8") : "# Bench results\n\n<!-- table:start -->\n<!-- table:end -->\n";
  const start = "<!-- table:start -->";
  const end = "<!-- table:end -->";
  const next = text.replace(new RegExp(`${start}[\\s\\S]*${end}`), `${start}\n${lines.join("\n")}\n${end}`);
  writeFileSync(md, next);
  process.stdout.write(lines.join("\n") + "\n");
}

const results = load();
if (!values.table) {
  mkdirSync(out, { recursive: true });
  if (!existsSync(ffBin) && (!values.tool || values.tool.includes("fframes"))) {
    throw new Error("bench: build the FFrames bench first: sh bench/fframes/build.sh");
  }
  const chrome = findChrome();
  results.machine = machine(chrome);
  if (values.stills) await stills(results, chrome);
  else await renders(results, chrome);
}
table(results);
