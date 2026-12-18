import { expect, test } from "vitest";
import { flush } from "solid-js";
import { en } from "./en.ts";
import { lang, problems, propName, readyLang, setLang, t } from "./index.ts";
import { vi } from "./vi.ts";

test("both languages have the same strings with the same values to fill in", () => {
  expect(Object.keys(vi).toSorted()).toEqual(Object.keys(en).toSorted());
  const holes = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).toSorted();
  for (const [key, text] of Object.entries(en)) expect(holes(vi[key as keyof typeof en]), key).toEqual(holes(text));
});

test("interpolation, plurals, prop names, and lazy Vietnamese switching work without i18next", async () => {
  await setLang("en");
  flush();
  expect(t("openFile")).toBe("Open file");
  expect(t("formatCode")).toBe("Format code");
  expect(t("notice_formatFailed")).toBe("Could not format file");
  expect(t("showFileList")).toBe("Show file list");
  expect(t("hideFileList")).toBe("Hide file list");
  expect(t("resizeFileList")).toBe("Resize file list");
  expect(t("closeTab", { file: "scene.ts" })).toBe("Close scene.ts");
  expect(problems(1)).toBe("1 problem");
  expect(problems(3)).toBe("3 problems");
  expect(propName("fontSize")).toBe("Size");
  expect(propName("customProp")).toBe("customProp");

  await readyLang();
  await setLang("vi");
  flush();
  expect(lang()).toBe("vi");
  expect(t("openFile")).toBe("Mở tệp");
  expect(t("formatCode")).toBe("Định dạng mã");
  expect(t("notice_formatFailed")).toBe("Không định dạng được tệp");
  expect(t("showFileList")).toBe("Hiện danh sách tệp");
  expect(t("hideFileList")).toBe("Ẩn danh sách tệp");
  expect(t("resizeFileList")).toBe("Đổi cỡ danh sách tệp");
  expect(t("closeTab", { file: "scene.ts" })).toBe("Đóng scene.ts");
  expect(problems(2)).toBe("2 vấn đề");
  await setLang("en");
});
