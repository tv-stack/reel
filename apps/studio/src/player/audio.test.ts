import { expect, test } from "vitest";
import { createAudioEngine, extractPeaks, resolveAudioUrl, sampleWaveform } from "./audio.ts";

test("resolveAudioUrl resolves root-relative public paths against the composition URL", () => {
  expect(resolveAudioUrl("/music.mp3", "http://127.0.0.1:4123/")).toBe("http://127.0.0.1:4123/music.mp3");
  expect(resolveAudioUrl("/sfx/hit.wav", "https://example.invalid/reel-studio/players/0/")).toBe("https://example.invalid/reel-studio/players/0/sfx/hit.wav");
  expect(resolveAudioUrl("https://cdn.example/a.mp3", "http://127.0.0.1:4123/")).toBe("https://cdn.example/a.mp3");
});

test("extractPeaks normalizes multi-channel peak amplitudes and sampleWaveform respects trimStart and looping", () => {
  const ch0 = new Float32Array([0, 0.25, 0.5, 0.25, 0, -0.5, -0.25, 0]);
  const ch1 = new Float32Array([0, 0.1, 0.2, 0.1, 0, -0.1, -0.1, 0]);
  const wf = extractPeaks({ numberOfChannels: 2, length: 8, duration: 4, getChannelData: (c) => (c === 0 ? ch0 : ch1) }, 4);
  expect(wf.duration).toBe(4);
  expect(wf.peaks).toEqual([0.5, 1, 1, 0.5]);

  // Trimmed second half (2s..4s) sampled into 2 bars -> [1, 0.5].
  expect(sampleWaveform(wf, 2, 2, 1, false, undefined, 2)).toEqual([1, 0.5]);

  // Looped clip wraps around the file duration cleanly.
  const looped = sampleWaveform(wf, 0, 8, 1, true, 4, 4);
  expect(looped).toHaveLength(4);
  expect(looped.every((v) => v > 0)).toBe(true);
});

test("createAudioEngine fails gracefully when Web Audio APIs or fetch are unavailable (headless resilience)", () => {
  const engine = createAudioEngine();
  const seen: string[] = [];
  expect(() => {
    engine.setMaster(0.6, false);
    engine.setMaster(0.6, true);
    engine.prepare([{ src: "/missing.mp3", from: 0 }], "http://127.0.0.1:1/", (src) => seen.push(src));
    engine.play([{ src: "/missing.mp3", from: 0 }], "http://127.0.0.1:1/", 0, 30, 120, new Set());
    engine.setMutedTracks(new Set([0]));
    engine.scrub([{ src: "/missing.mp3", from: 0 }], "http://127.0.0.1:1/", 15, 30, new Set());
    engine.stop();
    engine.dispose();
  }).not.toThrow();
  expect(seen).toEqual([]);
});
