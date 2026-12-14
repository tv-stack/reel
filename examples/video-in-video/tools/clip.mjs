// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// Makes public/clip.mp4, the clip the example plays: writes clip/public/beeps.wav (a short tone
// each second, made here from a sine wave), then renders clip/scene.ts with reel. Nothing is
// downloaded. Run: node tools/clip.mjs (outside this repository, set REEL_BIN to reel's bin/reel.js)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const reel = process.env.REEL_BIN ?? join(root, "../../packages/reel/bin/reel.js");

// 6 s, 48 kHz mono, 16 bit: a 0.15 s tone at the start of every second, rising in pitch.
const RATE = 48000;
const N = RATE * 6;
const pcm = new Int16Array(N);
for (let i = 0; i < N; i++) {
  const t = i / RATE;
  const second = Math.floor(t);
  const into = t - second;
  if (into < 0.15) pcm[i] = Math.round(Math.sin(2 * Math.PI * (440 + second * 110) * t) * Math.min(1, (0.15 - into) * 20) * 0.5 * 32767);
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
mkdirSync(join(root, "clip/public"), { recursive: true });
writeFileSync(join(root, "clip/public/beeps.wav"), Buffer.concat([header, Buffer.from(pcm.buffer)]));

mkdirSync(join(root, "public"), { recursive: true });
execFileSync(process.execPath, [reel, "render", join(root, "clip/scene.ts"), "-o", join(root, "public/clip.mp4"), "--no-daemon"], { stdio: "inherit" });
