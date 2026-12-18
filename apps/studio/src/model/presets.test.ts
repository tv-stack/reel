import { expect, test } from "vitest";
import { presetById, presetCode, presets, presetSpan, uniqueName } from "./presets.ts";

const video = { width: 1920, height: 1080, fps: 30, durationInFrames: 300 };

test("every preset is a sequence statement of valid code, with its name and the imports it uses", () => {
  expect(presets().map((p) => p.id)).toEqual(["title", "lowerThird", "chart", "highlight", "subtitles", "fade", "wipe", "flash"]);
  for (const preset of presets()) {
    const made = presetCode(preset, { ...video, at: 30, name: `${preset.base} 2` });
    // Plain JavaScript: it parses as a function's body (made, never called).
    const names = made.imports.flatMap((i) => i.names);
    expect(() => new Function("stage", ...names, made.code.replaceAll("$stage", "stage")), preset.id).not.toThrow();
    expect(made.code.startsWith(`// ${preset.base} (from the studio's presets)\n$stage.sequence({ from: ${made.from}, durationInFrames: ${made.durationInFrames} }, (s) => {`)).toBe(true);
    expect(made.code).toContain(`name: ${JSON.stringify(`${preset.base} 2`)}`);
    for (const { names } of made.imports) for (const n of names) expect(made.code, `${preset.id} uses ${n}`).toContain(n);
    // Every interpolate's frames go up.
    for (const m of made.code.matchAll(/interpolate\(local, \[([^\]]+)\]/g)) {
      const frames = m[1]!.split(",").map((f) => Number(f.trim()));
      if (frames.every(Number.isFinite)) expect(frames.every((f, i) => i === 0 || f > frames[i - 1]!), `${preset.id}: ${m[1]}`).toBe(true);
    }
  }
});

test("a block starts at the playhead, a transition is centered on it, both inside the video", () => {
  const title = presetById("title")!;
  const fade = presetById("fade")!;
  expect(presetSpan(title, { ...video, at: 60 })).toEqual({ from: 60, durationInFrames: 90 });
  expect(presetSpan(title, { ...video, at: 290 })).toEqual({ from: 210, durationInFrames: 90 });
  expect(presetSpan(fade, { ...video, at: 60 })).toEqual({ from: 45, durationInFrames: 30 });
  expect(presetSpan(fade, { ...video, at: 0 })).toEqual({ from: 0, durationInFrames: 30 });
  expect(presetSpan(title, { ...video, durationInFrames: 40, at: 0 })).toEqual({ from: 0, durationInFrames: 40 });
});

test("sizes follow the picture, and a name taken gets the next number", () => {
  const small = presetCode(presetById("title")!, { width: 960, height: 540, fps: 30, durationInFrames: 90, at: 0, name: "Title" });
  expect(small.code).toContain("fontSize: 60");
  expect(uniqueName("Title", ["Title", "Title 2", "x"])).toBe("Title 3");
  expect(uniqueName("Chart", ["Title"])).toBe("Chart");
});
