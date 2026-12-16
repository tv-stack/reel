import { expect, test } from "vitest";
import {
  buildCreateRequest,
  isValidHex,
  presetOf,
  stemFromFileName,
  validateDimensions,
  validateProjectName,
} from "./project.ts";

test("presetOf identifies standard aspect ratios and custom dimensions", () => {
  expect(presetOf(1920, 1080)).toBe("16:9");
  expect(presetOf(1080, 1920)).toBe("9:16");
  expect(presetOf(1080, 1080)).toBe("1:1");
  expect(presetOf(1280, 720)).toBe("custom");
});

test("validateProjectName mirrors backend path-safety rules", () => {
  expect(validateProjectName("my-intro")).toBeNull();
  expect(validateProjectName("campaigns/launch_2")).toBeNull();
  expect(validateProjectName("")).toBe("empty");
  expect(validateProjectName("../outside")).toBe("path");
  expect(validateProjectName("/abs")).toBe("path");
  expect(validateProjectName("foo\\bar")).toBe("path");
  expect(validateProjectName("node_modules")).toBe("reserved");
  expect(validateProjectName("a/b/c/d")).toBe("depth");
  expect(validateProjectName("bad name!")).toBe("chars");
  expect(validateProjectName(".hidden")).toBe("chars");
  expect(validateProjectName("a".repeat(121))).toBe("long");
});

test("validateDimensions and isValidHex catch invalid video settings", () => {
  expect(validateDimensions(1920, 1080)).toBeNull();
  expect(validateDimensions(1921, 1080)).toBe("odd");
  expect(validateDimensions(32, 1080)).toBe("range");
  expect(validateDimensions(1920, 5000)).toBe("range");
  expect(isValidHex("#101014")).toBe(true);
  expect(isValidHex("#fff")).toBe(true);
  expect(isValidHex("#101014ff")).toBe(true);
  expect(isValidHex("black")).toBe(false);
});

test("stemFromFileName produces a clean folder name", () => {
  expect(stemFromFileName("Launch Teaser.tsx")).toBe("launch-teaser");
  expect(stemFromFileName("node_modules.ts")).toBe("imported-scene");
  expect(stemFromFileName("!!!.ts")).toBe("imported-scene");
});

test("buildCreateRequest builds template and code payloads cleanly", () => {
  expect(
    buildCreateRequest({
      mode: "template",
      name: "  hero-intro ",
      template: "motion",
      width: 1080,
      height: 1920,
      fps: 60,
      durationInFrames: 180,
      background: "#000000",
      code: "",
    }),
  ).toEqual({
    name: "hero-intro",
    template: "motion",
    width: 1080,
    height: 1920,
    fps: 60,
    durationInFrames: 180,
    background: "#000000",
  });

  expect(
    buildCreateRequest({
      mode: "code",
      name: "ai-demo",
      template: "title",
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 150,
      background: "#101014",
      code: "export default defineComposition({});",
      fileName: "ai-demo.tsx",
    }),
  ).toEqual({
    name: "ai-demo",
    template: "code",
    code: "export default defineComposition({});",
    fileName: "ai-demo.tsx",
  });
});
