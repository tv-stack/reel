// reel's render time for the content scenes (reel only; no other tool has these): the
// video-in-video scene and the chart scene in reel/scenes/content/, 10 s at 1080p30 each. Makes
// the clip first (a tone track written here, then clip.ts rendered with reel) into
// bench/out/content/public, renders each scene `--runs` times by default and with
// `--deterministic`, prints the median wall time and writes it to `content` in bench/results.json
// (the benchmark page shows it). The MP4s stay in bench/out (ignored); delete the folder when done.
//
//   node bench/content.mjs [--runs 3]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const bench = dirname(fileURLToPath(import.meta.url));
const reel = join(bench, "../packages/reel/bin/reel.js");
const scenes = join(bench, "reel/scenes/content");
const out = join(bench, "out/content");
const pub = join(out, "public");
const { values } = parseArgs({ options: { runs: { type: "string", default: "3" } } });
const RUNS = Number(values.runs);
mkdirSync(pub, { recursive: true });

// 6 s, 48 kHz mono: a 0.15 s tone at the start of every second.
const RATE = 48000;
const pcm = new Int16Array(RATE * 6);
for (let i = 0; i < pcm.length; i++) {
  const t = i / RATE;
  const into = t - Math.floor(t);
  if (into < 0.15) pcm[i] = Math.round(Math.sin(2 * Math.PI * (440 + Math.floor(t) * 110) * t) * Math.min(1, (0.15 - into) * 20) * 0.5 * 32767);
}
const header = Buffer.alloc(44);
header.write("RIFF", 0);
header.writeUInt32LE(36 + pcm.byteLength, 4);
header.write("WAVEfmt ", 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write("data", 36);
header.writeUInt32LE(pcm.byteLength, 40);
writeFileSync(join(pub, "beeps.wav"), Buffer.concat([header, Buffer.from(pcm.buffer)]));

const render = (scene, file, extra = []) => {
  const t0 = performance.now();
  const r = JSON.parse(execFileSync(process.execPath, [reel, "render", join(scenes, scene), "-o", file, "--public", pub, "--no-daemon", "--json", ...extra], { cwd: out, encoding: "utf8" }));
  return { ms: performance.now() - t0, result: r };
};
render("clip.ts", join(pub, "clip.mp4"));

const date = new Date().toISOString().slice(0, 10);
const results = {};
for (const scene of ["video", "chart"]) {
  for (const mode of ["default", "deterministic"]) {
    const file = join(out, `${scene}-${mode}.mp4`);
    const times = [];
    for (let i = 0; i < RUNS; i++) times.push(render(`${scene}.ts`, file, mode === "deterministic" ? ["--deterministic"] : []).ms);
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] / 1000;
    results[`${scene} ${mode}`] = { scene, mode, medianMs: Math.round(median * 1000), fps: Number((300 / median).toFixed(1)), sizeMB: Number((statSync(file).size / 1e6).toFixed(1)), date };
    console.log(`${scene} ${mode}: ${median.toFixed(2)} s median (${(300 / median).toFixed(1)} fps; ${times.map((t) => (t / 1000).toFixed(2)).join(", ")})`);
  }
}
const all = JSON.parse(readFileSync(join(bench, "results.json"), "utf8"));
all.content = results;
writeFileSync(join(bench, "results.json"), `${JSON.stringify(all, null, 2)}\n`);
