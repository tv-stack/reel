// reel's encoding, measured (phase 3): parallel renders of the 60 s scenes, and software against
// hardware H.264 at a few bitrates, with the quality of each against the exact frames.
//
//   node bench/encode.mjs --parallel     # 60 s posters and blur: concurrency 1, 2, 4, in-page, hw
//   node bench/encode.mjs --quality      # 10 s scenes: sw and hw at 2, 4, 8 Mbit/s: PSNR, SSIM, size
//   options: --runs 3, --chrome <binary>; results go to bench/encode.json
//
// Quality: 20 frames of each scene (every 15th) are drawn as PNG stills (the exact pixels) and
// compared with the same frames of the video, decoded by FFmpeg (BT.709, as the encoders write),
// with FFmpeg's `psnr` and `ssim` filters. Needs `ffmpeg` on the PATH. Videos and frames go to
// bench/out/encode and are deleted.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const bench = dirname(fileURLToPath(import.meta.url));
const root = join(bench, "..");
const reelBin = join(root, "packages/reel/bin/reel.js");
const out = join(bench, "out/encode");
const resultsFile = join(bench, "encode.json");
const { values } = parseArgs({
  options: {
    parallel: { type: "boolean" },
    quality: { type: "boolean" },
    runs: { type: "string", default: "3" },
    chrome: { type: "string" },
  },
});
const { findChrome } = await import(join(root, "packages/reel/src/node/cdp.ts"));
const chrome = values.chrome ?? process.env.REEL_CHROME ?? findChrome();
const cwd = join(bench, "reel");
mkdirSync(out, { recursive: true });
const results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, "utf8")) : {};
const save = () => writeFileSync(resultsFile, JSON.stringify(results, null, 2) + "\n");
const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

/** Runs a command; resolves its wall time and the peak resident memory of it and its children. */
function measure(args) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    const child = spawn("node", args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    let peak = 0;
    const timer = setInterval(() => {
      const rss = new Map();
      const kids = new Map();
      for (const line of execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" }).trim().split("\n")) {
        const [pid, ppid, kb] = line.trim().split(/\s+/).map(Number);
        rss.set(pid, kb);
        kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
      }
      let sum = 0;
      for (const stack = [child.pid]; stack.length; ) {
        const p = stack.pop();
        sum += rss.get(p) ?? 0;
        stack.push(...(kids.get(p) ?? []));
      }
      peak = Math.max(peak, sum);
    }, 100);
    child.on("close", (code) => {
      clearInterval(timer);
      if (code !== 0) reject(new Error(`reel ${args.join(" ")} exited ${code}\n${log.slice(-2000)}`));
      else resolve({ ms: performance.now() - t0, peakMB: Math.round(peak / 1024), log });
    });
  });
}

const render = (scene, file, flags) => [reelBin, "render", `scenes/${scene}.ts`, "-o", file, "--chrome", chrome, "--no-daemon", "--json", ...flags];

if (values.parallel) {
  execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd });
  const setups = [
    { name: "sw, 1 at once (one page, one encoder)", flags: ["--concurrency", "1"] },
    { name: "sw, 2 at once (2 pages)", flags: ["--concurrency", "2"] },
    { name: `sw, auto (${Math.floor(availableParallelism() / 2)} pages here)`, flags: [] },
    { name: "sw, 4 encoders in one page (not deterministic)", flags: ["--pages", "1", "--segments", "4"] },
    { name: "hw, auto (1 page)", flags: ["--hw"] },
    { name: "hw, 2 at once", flags: ["--hw", "--concurrency", "2"] },
  ];
  results.parallel ??= {};
  for (const scene of ["long/posters", "long/blur"]) {
    for (const s of setups) {
      const times = [];
      const peaks = [];
      let size = 0;
      let report = null;
      for (let i = 0; i < Number(values.runs); i++) {
        const file = join(out, "parallel.mp4");
        const r = await measure(render(scene, file, s.flags));
        report = JSON.parse(r.log.split("\n").find((l) => l.startsWith("{")) ?? "{}").report;
        size = statSync(file).size;
        rmSync(file);
        times.push(r.ms);
        peaks.push(r.peakMB);
        console.log(`${scene} | ${s.name} | run ${i + 1}: ${(r.ms / 1000).toFixed(2)} s, ${r.peakMB} MB`);
      }
      results.parallel[`${scene}|${s.name}`] = {
        scene,
        setup: s.name,
        concurrency: report?.concurrency,
        medianMs: Math.round(median(times)),
        fps: Math.round((report.frames / median(times)) * 10000) / 10,
        peakMB: median(peaks),
        sizeMB: Math.round(size / 1e5) / 10,
      };
      save();
    }
  }
}

if (values.quality) {
  const frames = Array.from({ length: 20 }, (_, i) => i * 15);
  results.quality ??= {};
  for (const scene of ["title", "posters", "blur"]) {
    // The exact frames, as PNG stills.
    const refDir = join(out, `ref-${scene}`);
    mkdirSync(refDir, { recursive: true });
    for (const [i, f] of frames.entries()) {
      execFileSync("node", [reelBin, "still", `scenes/${scene}.ts`, "--frame", String(f), "-o", join(refDir, `${String(i).padStart(3, "0")}.png`), "--chrome", chrome], { cwd });
    }
    for (const accel of ["sw", "hw"]) {
      for (const bitrate of ["2M", "4M", "8M"]) {
        const file = join(out, `${scene}-${accel}-${bitrate}.mp4`);
        const r = await measure(render(scene, file, [`--${accel}`, "--bitrate", bitrate]));
        const size = statSync(file).size;
        const select = frames.map((f) => `eq(n\\,${f})`).join("+");
        const ff = spawnSync(
          "ffmpeg",
          [
            "-hide_banner", "-i", join(refDir, "%03d.png"), "-i", file, "-filter_complex",
            `[1:v]select='${select}',setpts=N/TB,format=yuv420p,split[d1][d2];` +
              `[0:v]setpts=N/TB,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,split[r1][r2];` +
              `[r1][d1]psnr;[r2][d2]ssim`,
            "-f", "null", "-",
          ],
          { encoding: "utf8" },
        );
        const psnr = Number(/PSNR .*average:([\d.]+)/.exec(ff.stderr)?.[1]);
        const ssim = Number(/SSIM .*All:([\d.]+)/.exec(ff.stderr)?.[1]);
        console.log(`${scene} ${accel} ${bitrate}: ${(r.ms / 1000).toFixed(2)} s, ${(size / 1e6).toFixed(1)} MB, PSNR ${psnr} dB, SSIM ${ssim}`);
        rmSync(file);
        results.quality[`${scene}|${accel}|${bitrate}`] = { scene, accel, bitrate, ms: Math.round(r.ms), sizeMB: Math.round(size / 1e5) / 10, mbps: Math.round(((size * 8) / 10 / 1e6) * 100) / 100, psnr, ssim };
        save();
      }
    }
    rmSync(refDir, { recursive: true, force: true });
  }
}
execFileSync("node", [reelBin, "stop", "--chrome", chrome], { cwd });
