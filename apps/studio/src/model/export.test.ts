import { expect, test } from "vitest";
import { baseName, exportRequest, outputName, type ExportForm } from "./export.ts";

const form: ExportForm = { kind: "video", output: " out/a.mp4 ", range: "all", from: 50, to: 10, frame: 7, count: 12, content: "default" };
test("an export asks only for what its kind reads", () => {
  expect(exportRequest(form, 99)).toEqual({ kind: "video", output: "out/a.mp4" });
  expect(exportRequest({ ...form, range: "part", content: "detail" }, 99)).toEqual({ kind: "video", output: "out/a.mp4", from: 10, to: 51, content: "detail" });
  expect(exportRequest({ ...form, range: "part", to: 500 }, 99)).toMatchObject({ from: 50, to: 100 });
  expect(exportRequest({ ...form, kind: "still" }, 99)).toEqual({ kind: "still", output: "out/a.mp4", frame: 7 });
  expect(exportRequest({ ...form, kind: "sheet" }, 99)).toEqual({ kind: "sheet", output: "out/a.mp4", count: 12 });
  expect([outputName("a", "video"), outputName("a", "still"), outputName("a", "sheet")]).toEqual(["out/a.mp4", "out/a.png", "out/a-sheet.jpg"]);
});
test("an export is named after its folder, or its file", () => {
  expect(["examples/title-intro/scene.ts", "scene.ts", "a/intro.tsx"].map(baseName)).toEqual(["title-intro", "scene", "intro"]);
});
