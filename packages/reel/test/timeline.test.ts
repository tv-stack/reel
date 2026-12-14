import { availableParallelism, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { audioGain, normalizeAudioTrack } from "../src/core/audio.ts";
import { defineComposition } from "../src/core/composition.ts";
import { sequence, series } from "../src/core/sequence.ts";
import { fixedRuns, splitFrames } from "../src/shared/segments.ts";
import { autoConcurrency, LONG_VIDEO_ENCODERS, LONG_VIDEO_SECONDS } from "../src/node/render.ts";
import { fastRequest } from "../src/node/client.js";

describe("sequence", () => {
  it("covers from to from + durationInFrames - 1 and counts from 0", () => {
    const s = sequence({ from: 30, durationInFrames: 60 });
    expect(s.end).toBe(90);
    expect([29, 30, 89, 90].map((f) => s.contains(f))).toEqual([false, true, true, false]);
    expect(s.local(30)).toBe(0);
    expect(s.local(45)).toBe(15);
    expect(s.local(10)).toBe(-20);
  });

  it("gives progress from 0 at the first frame to 1 at the last, clamped", () => {
    const s = sequence({ from: 10, durationInFrames: 11 });
    expect(s.progress(5)).toBe(0);
    expect(s.progress(10)).toBe(0);
    expect(s.progress(15)).toBe(0.5);
    expect(s.progress(20)).toBe(1);
    expect(s.progress(40)).toBe(1);
  });

  it("runs to the end by default", () => {
    const s = sequence();
    expect(s.from).toBe(0);
    expect(s.contains(1e9)).toBe(true);
  });

  it("rejects fractional or empty runs", () => {
    expect(() => sequence({ from: 1.5 })).toThrow(/from/);
    expect(() => sequence({ durationInFrames: 0 })).toThrow(/durationInFrames/);
    expect(() => sequence({ durationInFrames: 2.5 })).toThrow(/durationInFrames/);
  });
});

describe("series", () => {
  it("plays parts back to back", () => {
    const [a, b, c] = series([{ durationInFrames: 30 }, { durationInFrames: 45 }, { durationInFrames: 15 }]);
    expect([a.from, a.end, b.from, b.end, c.from, c.end]).toEqual([0, 30, 30, 75, 75, 90]);
  });

  it("overlaps on a negative offset and leaves a gap on a positive one, moving later parts", () => {
    const [a, b, c] = series(
      [{ durationInFrames: 60 }, { durationInFrames: 90, offset: -15 }, { durationInFrames: 10, offset: 5 }],
      100,
    );
    expect([a.from, a.end]).toEqual([100, 160]);
    expect([b.from, b.end]).toEqual([145, 235]);
    expect([c.from, c.end]).toEqual([240, 250]);
  });
});

describe("audio", () => {
  it("fills in defaults and checks values", () => {
    expect(normalizeAudioTrack({ src: "/a.mp3" })).toEqual({
      src: "/a.mp3",
      from: 0,
      trimStart: 0,
      duration: null,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
    });
    expect(() => normalizeAudioTrack({ src: "" })).toThrow(/src/);
    expect(() => normalizeAudioTrack({ src: "/a", from: -1 })).toThrow(/from/);
    expect(() => normalizeAudioTrack({ src: "/a", volume: -0.5 })).toThrow(/volume/);
    expect(() => normalizeAudioTrack({ src: "/a", duration: 0 })).toThrow(/duration/);
  });

  it("ramps the gain in and out", () => {
    const t = { volume: 0.5, fadeIn: 1, fadeOut: 2 };
    expect(audioGain(0, 10, t)).toBe(0);
    expect(audioGain(0.5, 10, t)).toBe(0.25);
    expect(audioGain(5, 10, t)).toBe(0.5);
    expect(audioGain(9, 10, t)).toBe(0.25);
    expect(audioGain(10, 10, t)).toBe(0);
    expect(audioGain(11, 10, t)).toBe(0);
    expect(audioGain(3, 10, {})).toBe(1);
  });

  it("is checked by defineComposition", () => {
    const base = { width: 2, height: 2, fps: 30, durationInFrames: 1, setup: () => () => {} };
    expect(() => defineComposition({ ...base, audio: [{ src: "/a.mp3", fadeIn: 1 }] })).not.toThrow();
    expect(() => defineComposition({ ...base, audio: [{ src: "/a.mp3", from: 0.5 }] })).toThrow(/from/);
  });
});

describe("splitFrames", () => {
  it("starts every run on a key frame and covers every frame once", () => {
    const runs = splitFrames(0, 300, 3, 60);
    expect(runs).toEqual([
      { index: 0, from: 0, to: 120 },
      { index: 1, from: 120, to: 180 },
      { index: 2, from: 180, to: 300 },
    ]);
    for (const r of runs) expect(r.from % 60).toBe(0);
  });

  it("never makes more runs than key frames", () => {
    expect(splitFrames(0, 50, 4, 60)).toEqual([{ index: 0, from: 0, to: 50 }]);
    expect(splitFrames(10, 140, 8, 60).map((r) => [r.from, r.to])).toEqual([
      [10, 70],
      [70, 130],
      [130, 140],
    ]);
  });
});

describe("fixedRuns", () => {
  it("cuts runs from the video alone: about one per 5 s, at most 8, on key frames", () => {
    expect(fixedRuns(0, 300, 30).map((r) => [r.from, r.to])).toEqual([[0, 180], [180, 300]]);
    expect(fixedRuns(0, 90, 30)).toEqual([{ index: 0, from: 0, to: 90 }]);
    const long = fixedRuns(0, 1800, 30);
    expect(long.length).toBe(8);
    for (const r of long) expect(r.from % 60).toBe(0);
    expect(long[long.length - 1]!.to).toBe(1800);
  });
});

describe("autoConcurrency", () => {
  const cores = availableParallelism();
  it("keeps three quarters of the cores for a short video in one page", () => {
    expect(autoConcurrency("software", 300, 30, false)).toBe(Math.max(1, Math.min(Math.round((cores * 3) / 4), 8, 5)));
  });
  it("caps the encoders of one page from 20 s on", () => {
    expect(autoConcurrency("software", 30 * LONG_VIDEO_SECONDS, 30, false)).toBeLessThanOrEqual(LONG_VIDEO_ENCODERS);
    expect(autoConcurrency("software", 1800, 30, false)).toBe(Math.max(1, Math.min(Math.round((cores * 3) / 4), LONG_VIDEO_ENCODERS)));
    expect(autoConcurrency("hardware", 1800, 30, false)).toBe(1);
  });
  it("leaves deterministic pages as they were", () => {
    expect(autoConcurrency("software", 1800, 30)).toBe(Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(totalmem() / 1.5e9), 8)));
  });
});

describe("render request", () => {
  const entry = fileURLToPath(new URL("./fixtures/long.ts", import.meta.url));
  it("reads the render flags in plain JavaScript (the fast path)", () => {
    const r = fastRequest("render", entry, { bitrate: "4M", content: "detail", concurrency: "3", frames: "0:60", deterministic: true });
    expect(r.cmd).toBe("render");
    if (r.cmd !== "render") return;
    expect(r.video).toMatchObject({ bitrate: 4e6, audioBitrate: 192e3, content: "detail", concurrency: 3, from: 0, to: 60, deterministic: true, acceleration: "software" });
    expect(r.video.output.endsWith("out/long.mp4")).toBe(true);
  });
  it("refuses bad flags with a usage error", () => {
    expect(() => fastRequest("render", entry, { content: "sharp" })).toThrow(/--content/);
    expect(() => fastRequest("render", entry, { hw: true, sw: true })).toThrow(/not both/);
    expect(() => fastRequest("render", entry, { bitrate: "fast" })).toThrow(/--bitrate/);
    expect(() => fastRequest("render", entry, { output: "a.mov" })).toThrow(/mp4/);
  });
});
