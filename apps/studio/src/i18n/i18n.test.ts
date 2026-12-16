import { expect, test } from "vitest";
import { en } from "./en.ts";
import { lang, problems, propName, readyLang, setLang, t } from "./index.ts";
import { vi } from "./vi.ts";

test("both languages have the same strings with the same values to fill in", () => {
  expect(Object.keys(vi).toSorted()).toEqual(Object.keys(en).toSorted());
  const holes = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).toSorted();
  for (const [key, text] of Object.entries(en)) expect(holes(vi[key as keyof typeof en]), key).toEqual(holes(text));
});

test("interpolation, plurals, prop names, and lazy Vietnamese switching work without i18next", async () => {
  setLang("en");
  expect(t("openFile")).toBe("Open file");
  expect(t("closeTab", { file: "scene.ts" })).toBe("Close scene.ts");
  expect(problems(1)).toBe("1 problem");
  expect(problems(3)).toBe("3 problems");
  expect(propName("fontSize")).toBe("Size");
  expect(propName("customProp")).toBe("customProp");

  setLang("vi");
  await new Promise((r) => setTimeout(r, 20));
  await readyLang();
  expect(lang.now()).toBe("vi");
  expect(t("openFile")).toBe("Mở tệp");
  expect(t("closeTab", { file: "scene.ts" })).toBe("Đóng scene.ts");
  expect(problems(2)).toBe("2 vấn đề");
  setLang("en");
});
