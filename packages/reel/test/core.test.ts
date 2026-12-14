import { describe, expect, it } from "vitest";
import { defineComposition } from "../src/core/composition.ts";
import { Easing } from "../src/core/easing.ts";
import { interpolate } from "../src/core/interpolate.ts";
import { createRandom, random } from "../src/core/random.ts";
import { spring } from "../src/core/spring.ts";
import { seconds } from "../src/index.ts";

describe("interpolate", () => {
  it("maps linearly inside the range and clamps outside by default", () => {
    expect(interpolate(15, [0, 30], [0, 1])).toBe(0.5);
    expect(interpolate(-5, [0, 30], [0, 1])).toBe(0);
    expect(interpolate(45, [0, 30], [0, 1])).toBe(1);
  });

  it("extends or passes the input through when asked", () => {
    expect(interpolate(60, [0, 30], [0, 1], { extrapolateRight: "extend" })).toBe(2);
    expect(interpolate(-7, [0, 30], [0, 1], { extrapolateLeft: "identity" })).toBe(-7);
  });

  it("picks the segment of a multi-point range", () => {
    const fade = (f: number) => interpolate(f, [0, 10, 90, 100], [0, 1, 1, 0]);
    expect(fade(5)).toBe(0.5);
    expect(fade(50)).toBe(1);
    expect(fade(95)).toBe(0.5);
  });

  it("applies the easing to the progress", () => {
    expect(interpolate(5, [0, 10], [0, 100], { easing: Easing.quad })).toBe(25);
  });

  it("rejects bad ranges", () => {
    expect(() => interpolate(0, [0], [0])).toThrow();
    expect(() => interpolate(0, [0, 1], [0, 1, 2])).toThrow();
    expect(() => interpolate(0, [1, 0], [0, 1])).toThrow();
  });
});

describe("Easing", () => {
  const all = [Easing.linear, Easing.quad, Easing.cubic, Easing.sin, Easing.circle, Easing.ease, Easing.out(Easing.cubic), Easing.inOut(Easing.quad)];

  it("starts at 0 and ends at 1", () => {
    for (const e of all) {
      expect(e(0)).toBeCloseTo(0, 6);
      expect(e(1)).toBeCloseTo(1, 6);
    }
  });

  it("matches CSS cubic-bezier(0.25, 0.1, 0.25, 1) for ease", () => {
    // Known value of CSS `ease` at x = 0.5.
    expect(Easing.ease(0.5)).toBeCloseTo(0.8024, 3);
  });

  it("out and inOut mirror the curve", () => {
    expect(Easing.out(Easing.quad)(0.5)).toBe(0.75);
    expect(Easing.inOut(Easing.quad)(0.25)).toBe(0.125);
    expect(Easing.inOut(Easing.quad)(0.75)).toBe(0.875);
  });
});

describe("spring", () => {
  it("starts at from and settles at to", () => {
    expect(spring({ frame: 0, fps: 30 })).toBe(0);
    expect(spring({ frame: 300, fps: 30 })).toBeCloseTo(1, 4);
    expect(spring({ frame: 300, fps: 30, from: 10, to: -10 })).toBeCloseTo(-10, 3);
  });

  it("overshoots when underdamped and does not when critically or overdamped", () => {
    const peak = (damping: number) =>
      Math.max(...Array.from({ length: 120 }, (_, f) => spring({ frame: f, fps: 30, config: { damping } })));
    expect(peak(5)).toBeGreaterThan(1);
    expect(peak(20)).toBeLessThanOrEqual(1 + 1e-9);
    expect(peak(40)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it("holds from during the delay", () => {
    expect(spring({ frame: 10, fps: 30, delay: 15 })).toBe(0);
    expect(spring({ frame: 20, fps: 30, delay: 15 })).toBe(spring({ frame: 5, fps: 30 }));
  });

  it("depends on the frame only", () => {
    expect(spring({ frame: 17, fps: 30 })).toBe(spring({ frame: 17, fps: 30 }));
  });
});

describe("random", () => {
  it("is stable for a seed and stays in [0, 1)", () => {
    expect(random("star-3")).toBe(random("star-3"));
    expect(random(1)).not.toBe(random(2));
    for (let i = 0; i < 1000; i++) {
      const v = random(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("gives the same sequence for the same seed", () => {
    const a = createRandom("seq");
    const b = createRandom("seq");
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
  });
});

describe("composition", () => {
  const base = { width: 1920, height: 1080, fps: 30, durationInFrames: 300, setup: () => () => {} };

  it("accepts a valid composition", () => {
    expect(defineComposition(base)).toBe(base);
  });

  it("rejects odd sizes, a bad rate or a fractional length", () => {
    expect(() => defineComposition({ ...base, width: 1921 })).toThrow();
    expect(() => defineComposition({ ...base, fps: 0 })).toThrow();
    expect(() => defineComposition({ ...base, durationInFrames: 10.5 })).toThrow();
  });

  it("takes the encoder's content (checked when the video is encoded)", () => {
    expect(defineComposition({ ...base, content: "detail" }).content).toBe("detail");
  });

  it("converts seconds to frames", () => {
    expect(seconds(2, 30)).toBe(60);
    expect(seconds(0.5, 25)).toBe(13);
  });
});
