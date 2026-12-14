// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// Writes public/music.wav: a calm music bed made here from sine and triangle waves (a pad of four
// chords, a bass note per bar, a plucked arpeggio and a soft kick), 48 kHz stereo, 16 bit.
// No samples, nothing recorded. Run: node tools/music.mjs [seconds, default 28]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 48000;
const SECONDS = Number(process.argv[2] ?? 28);
const BPM = 96;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const N = Math.round(RATE * SECONDS);
const out = join(dirname(fileURLToPath(import.meta.url)), "../public/music.wav");
mkdirSync(dirname(out), { recursive: true });

const midi = (m) => 440 * 2 ** ((m - 69) / 12);
// Fmaj7, Am7, Dm7, Cmaj7 (as MIDI notes), one per bar.
const CHORDS = [
  [53, 57, 60, 64],
  [57, 60, 64, 67],
  [50, 57, 60, 65],
  [48, 55, 59, 64],
];
const L = new Float32Array(N);
const R = new Float32Array(N);
const tri = (p) => 2 * Math.abs(2 * (p - Math.floor(p + 0.5))) - 1;

for (let i = 0; i < N; i++) {
  const t = i / RATE;
  const bar = Math.floor(t / BAR);
  const chord = CHORDS[bar % 4];
  const inBar = t - bar * BAR;
  // Pad: each chord swells in and out over its bar, slightly detuned left and right.
  const env = Math.min(1, inBar / 0.6) * Math.min(1, (BAR - inBar) / 0.4 + 0.25);
  let l = 0;
  let r = 0;
  for (const m of chord) {
    const f = midi(m + 12);
    l += Math.sin(2 * Math.PI * f * 0.998 * t) * 0.045 * env;
    r += Math.sin(2 * Math.PI * f * 1.002 * t) * 0.045 * env;
  }
  // Bass: the chord's root, on each bar.
  const bassEnv = Math.exp(-inBar * 1.2);
  const bass = Math.sin(2 * Math.PI * midi(chord[0] - 12) * t) * 0.16 * bassEnv;
  l += bass;
  r += bass;
  // Pluck: an arpeggio in eighths, panned from side to side.
  const eighth = BEAT / 2;
  const step = Math.floor(t / eighth);
  const inStep = t - step * eighth;
  const note = chord[[0, 1, 2, 3, 2, 1, 3, 2][step % 8]] + 24;
  const pluck = tri(midi(note) * t) * 0.06 * Math.exp(-inStep * 9);
  const pan = 0.5 + 0.35 * Math.sin(step * 0.9);
  l += pluck * (1 - pan);
  r += pluck * pan;
  // Kick: a falling sine on beats 1 and 3, from bar 2 on.
  const beat = Math.floor(t / BEAT);
  const inBeat = t - beat * BEAT;
  if (bar >= 2 && beat % 2 === 0) {
    const kick = Math.sin(2 * Math.PI * (45 * inBeat + 60 * (1 - Math.exp(-inBeat * 30)) / 30)) * 0.28 * Math.exp(-inBeat * 10);
    l += kick;
    r += kick;
  }
  L[i] = l;
  R[i] = r;
}

const data = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), i * 4);
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), i * 4 + 2);
}
const head = Buffer.alloc(44);
head.write("RIFF", 0);
head.writeUInt32LE(36 + data.length, 4);
head.write("WAVEfmt ", 8);
head.writeUInt32LE(16, 16);
head.writeUInt16LE(1, 20);
head.writeUInt16LE(2, 22);
head.writeUInt32LE(RATE, 24);
head.writeUInt32LE(RATE * 4, 28);
head.writeUInt16LE(4, 32);
head.writeUInt16LE(16, 34);
head.write("data", 36);
head.writeUInt32LE(data.length, 40);
writeFileSync(out, Buffer.concat([head, data]));
console.log(`wrote ${SECONDS} s to ${out}`);
