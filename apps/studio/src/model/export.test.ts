import { expect, test } from "vitest";
import { baseName, exportRequest, hasQuality, isRange, outputName, retarget, type ExportForm } from "./export.ts";

const form: ExportForm = { kind: "video", output: " out/a.mp4 ", range: "all", from: 50, to: 10, frame: 7, count: 12, content: "default" };
test("an export asks only for what its kind reads", () => {
  expect(exportRequest(form, 99)).toEqual({ kind: "video", output: "out/a.mp4" });
  expect(exportRequest({ ...form, range: "part", content: "detail" }, 99)).toEqual({ kind: "video", output: "out/a.mp4", from: 10, to: 51, content: "detail" });
  expect(exportRequest({ ...form, range: "part", to: 500 }, 99)).toMatchObject({ from: 50, to: 100 });
  expect(exportRequest({ ...form, kind: "still" }, 99)).toEqual({ kind: "still", output: "out/a.mp4", frame: 7 });
  expect(exportRequest({ ...form, kind: "sheet" }, 99)).toEqual({ kind: "sheet", output: "out/a.mp4", count: 12 });
  expect([outputName("a", "video"), outputName("a", "still"), outputName("a", "sheet")]).toEqual(["out/a.mp4", "out/a.png", "out/a-sheet.jpg"]);
});
test("GIF, WebM and PNG sequence exports carry their own options and a quality preset", () => {
  expect(exportRequest({ ...form, kind: "gif", output: "out/a.gif", quality: "low" }, 99)).toEqual({ kind: "gif", output: "out/a.gif", quality: "low", fps: 15, scale: 0.5 });
  expect(exportRequest({ ...form, kind: "gif", output: "out/a.gif", fps: 24, scale: 1, range: "part", from: 0, to: 29 }, 99)).toEqual({ kind: "gif", output: "out/a.gif", fps: 24, scale: 1, from: 0, to: 30 });
  expect(exportRequest({ ...form, kind: "webm", output: "out/a.webm", quality: "max" }, 99)).toEqual({ kind: "webm", output: "out/a.webm", quality: "max" });
  expect(exportRequest({ ...form, kind: "webm", output: "out/a.webm", alpha: false }, 99)).toEqual({ kind: "webm", output: "out/a.webm", alpha: false });
  expect(exportRequest({ ...form, kind: "sequence", output: "out/a-frames/", scale: 0.25, quality: "low" }, 99)).toEqual({ kind: "sequence", output: "out/a-frames/", scale: 0.25 });
  expect(exportRequest({ ...form, kind: "still", quality: "medium" }, 99)).toMatchObject({ quality: "medium" });
  expect(exportRequest({ ...form, kind: "sheet", quality: "medium" }, 99)).not.toHaveProperty("quality");
  expect([outputName("a", "webm"), outputName("a", "gif"), outputName("a", "sequence")]).toEqual(["out/a.webm", "out/a.gif", "out/a-frames/"]);
  expect(["video", "webm", "gif", "sequence", "still", "sheet"].map((k) => [isRange(k as never), hasQuality(k as never)])).toEqual([
    [true, true],
    [true, true],
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]);
});
test("changing the kind keeps a name of one's own with the new ending", () => {
  expect(retarget("out/a.mp4", "a", "video", "gif")).toBe("out/a.gif");
  expect(retarget("renders/teaser.mp4", "a", "video", "sequence")).toBe("renders/teaser-frames/");
  expect(retarget("renders/teaser-frames/", "a", "sequence", "webm")).toBe("renders/teaser.webm");
  expect(retarget("renders/teaser-sheet.jpg", "a", "sheet", "still")).toBe("renders/teaser.png");
  expect(retarget("", "a", "video", "gif")).toBe("out/a.gif");
});
test("an export is named after its folder, or its file", () => {
  expect(["examples/title-intro/scene.ts", "scene.ts", "a/intro.tsx"].map(baseName)).toEqual(["title-intro", "scene", "intro"]);
});
