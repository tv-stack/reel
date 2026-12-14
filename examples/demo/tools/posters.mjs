// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// Writes the demo's poster art to public/posters/1..8.png: abstract shapes (a gradient sky, a
// sun or moon, rings, hills, stripes) drawn pixel by pixel from a seed. No real posters, logos or
// names: every image is made here. Run: node tools/posters.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const W = 600;
const H = 900;
const out = join(dirname(fileURLToPath(import.meta.url)), "../public/posters");
mkdirSync(out, { recursive: true });

const PALETTES = [
  ["#0b1d3a", "#1d6fa3", "#ffd166", "#f4f1de"],
  ["#2b0f3a", "#c0397a", "#ffb4a2", "#fff3e6"],
  ["#06281f", "#1f8a5b", "#c7f464", "#eafff4"],
  ["#3a1206", "#c4501b", "#ffc857", "#fff5e1"],
  ["#10102a", "#4b3fb5", "#7ee0ff", "#eef3ff"],
  ["#1c2a2e", "#3e8e7e", "#f2a541", "#fbf4e8"],
  ["#2a0a10", "#8e1b3c", "#f78fb3", "#ffeef4"],
  ["#0d1b2a", "#415a77", "#e0e1dd", "#ffffff"],
];

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// A small seeded generator, so the files are the same on every run.
function rng(seed) {
  let s = seed * 2654435761 >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(rgb) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

PALETTES.forEach((pal, n) => {
  const [deep, mid, sun, light] = pal.map(hex);
  const r = rng(n + 1);
  const sunX = 150 + r() * 300;
  const sunY = 220 + r() * 160;
  const sunR = 90 + r() * 70;
  const hills = Array.from({ length: 3 }, (_, i) => ({ base: 560 + i * 110, amp: 30 + r() * 50, freq: 0.006 + r() * 0.01, phase: r() * 6 }));
  const stripes = n % 2 === 0;
  const buf = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = mix(deep, mid, Math.min(1, y / 700));
      const d = Math.hypot(x - sunX, y - sunY);
      // A soft glow, the disc, and thin rings around it.
      c = mix(c, sun, Math.max(0, 1 - d / (sunR * 2.6)) * 0.45);
      if (d < sunR) c = mix(sun, light, Math.max(0, (sunY - y) / sunR) * 0.5);
      else if (Math.abs((d - sunR) % 40 - 20) < 1.2 && d < sunR * 2.4) c = mix(c, light, 0.35);
      if (stripes && d < sunR && Math.floor((y - sunY + sunR) / 14) % 3 === 2) c = mix(c, deep, 0.55);
      hills.forEach((h, i) => {
        const top = h.base + Math.sin(x * h.freq + h.phase) * h.amp + Math.sin(x * h.freq * 2.7) * h.amp * 0.3;
        if (y > top) c = mix(deep, mid, 0.55 - i * 0.22);
      });
      // A fine grain, from the position only.
      const g = ((Math.sin(x * 12.9898 + y * 78.233 + n) * 43758.5453) % 1) * 6;
      const o = (y * W + x) * 3;
      buf[o] = Math.max(0, Math.min(255, c[0] + g));
      buf[o + 1] = Math.max(0, Math.min(255, c[1] + g));
      buf[o + 2] = Math.max(0, Math.min(255, c[2] + g));
    }
  }
  writeFileSync(join(out, `${n + 1}.png`), png(buf));
});
console.log(`wrote ${PALETTES.length} posters to ${out}`);
