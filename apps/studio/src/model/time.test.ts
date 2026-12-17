import { expect, test } from "vitest";
import { audioProps, clampScroll, follow, moveSpan, packLanes, splitAudioProps, splitSpan, stepFrame, tickSteps, ticks, timecode, trimEnd, trimStart, zoomAt, MAX_ZOOM } from "./time.ts";

test("time codes count minutes, seconds and frames", () => {
  expect(timecode(0, 30)).toBe("0:00:00");
  expect(timecode(95, 30)).toBe("0:03:05");
  expect(timecode(60 * 25 + 24, 25)).toBe("1:00:24");
  expect(timecode(30, 29.97)).toBe("0:01:00");
});

test("marks stay apart at every zoom, and small ones split the large ones evenly", () => {
  for (const fps of [24, 25, 30, 60]) {
    for (const zoom of [0.02, 0.1, 0.7, 2, 8, 40]) {
      const { major, minor } = tickSteps(zoom, fps);
      expect(major * zoom).toBeGreaterThanOrEqual(64);
      expect(major % minor).toBe(0);
      const marks = ticks(100, 400, zoom, fps);
      expect(marks.every((t) => t.frame % minor === 0 && t.major === (t.frame % major === 0))).toBe(true);
    }
  }
});

test("zooming keeps the frame under the pointer, inside the limits", () => {
  const view = { zoom: 2, scroll: 100 };
  const next = zoomAt(view, 1.5, 200, 500, 900);
  expect((next.scroll + 200) / next.zoom).toBeCloseTo((view.scroll + 200) / view.zoom);
  expect(zoomAt(view, 1e6, 0, 500, 900).zoom).toBe(MAX_ZOOM);
  // Out as far as the whole video in view, and no further.
  expect(zoomAt(view, 1e-6, 0, 500, 900)).toEqual({ zoom: 500 / 900, scroll: 0 });
});

test("the view follows the playhead and stays on the video", () => {
  expect(follow(0, 10, 2, 500, 900)).toBe(0);
  expect(follow(0, 300, 2, 500, 900)).toBeGreaterThan(0);
  expect(follow(0, 899, 2, 500, 900)).toBe(1300);
  expect(clampScroll(-5, 2, 500, 900)).toBe(0);
  expect(clampScroll(50, 0.1, 500, 900)).toBe(0);
});

const limits = { min: 0, points: [0, 60, 120], reach: 5 };

test("a moved clip snaps with the end that is nearer a point", () => {
  expect(moveSpan({ from: 10, duration: 30 }, 47, limits)).toEqual({ from: 60, duration: 30, snapped: 60 });
  expect(moveSpan({ from: 10, duration: 30 }, 18, limits)).toEqual({ from: 30, duration: 30, snapped: 60 });
  expect(moveSpan({ from: 10, duration: 30 }, 10, limits)).toEqual({ from: 20, duration: 30, snapped: null });
  expect(moveSpan({ from: 10, duration: 30 }, 47, { ...limits, reach: 0 }).from).toBe(57);
  expect(moveSpan({ from: 10, duration: 30 }, -90, limits).from).toBe(0);
});

test("trimming keeps the other end and at least one frame", () => {
  expect(trimStart({ from: 10, duration: 80 }, 48, limits)).toEqual({ from: 60, duration: 30, snapped: 60 });
  expect(trimStart({ from: 10, duration: 80 }, 500, limits)).toEqual({ from: 89, duration: 1, snapped: null });
  expect(trimStart({ from: 10, duration: 80 }, -50, { ...limits, min: 5, points: [] }).from).toBe(5);
  expect(trimEnd({ from: 10, duration: 80 }, 27, limits)).toEqual({ from: 10, duration: 110, snapped: 120 });
  expect(trimEnd({ from: 10, duration: 80 }, -500, limits)).toEqual({ from: 10, duration: 1, snapped: null });
});

test("cutting the start of a sound moves into its file", () => {
  expect(audioProps({ from: 30, duration: 90 }, { from: 45, duration: 75 }, { trimStart: 1 }, 30)).toEqual({ from: 45, duration: 2.5, trimStart: 1.5 });
  expect(audioProps({ from: 30, duration: 90 }, { from: 45, duration: 75 }, { playbackRate: 2 }, 30).trimStart).toBe(1);
  expect(audioProps({ from: 30, duration: 90 }, { from: 60, duration: 90 }, {}, 30)).toEqual({ from: 60 });
  expect(audioProps({ from: 30, duration: 90 }, { from: 30, duration: 60 }, {}, 30)).toEqual({ duration: 2 });
});

test("clips that do not overlap share a row", () => {
  expect(packLanes([{ from: 0, duration: 50 }, { from: 50, duration: 50 }, { from: 90, duration: 50 }, { from: 100, duration: 10 }])).toEqual([0, 0, 1, 0]);
});

test("steps stop at the first and the last frame", () => {
  expect(stepFrame(0, -1, 300)).toBe(0);
  expect(stepFrame(299, 30, 300)).toBe(299);
});

test("splitSpan and splitAudioProps cut clips strictly inside their span and advance trimStart", () => {
  expect(splitSpan({ from: 30, duration: 60 }, 30)).toBeNull();
  expect(splitSpan({ from: 30, duration: 60 }, 90)).toBeNull();
  expect(splitSpan({ from: 30, duration: 60 }, 50)).toEqual([
    { from: 30, duration: 20 },
    { from: 50, duration: 40 },
  ]);

  const split = splitAudioProps({ from: 30, duration: 90 }, 60, { src: "/m.mp3", trimStart: 0.5, volume: 0.8, fadeOut: 1, playbackRate: 1.5 }, 30);
  expect(split).toEqual({
    first: { duration: 1, fadeOut: null },
    second: { src: "/m.mp3", from: 60, trimStart: 2, duration: 2, volume: 0.8, fadeOut: 1, playbackRate: 1.5 },
  });
});
