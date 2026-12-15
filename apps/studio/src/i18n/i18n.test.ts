import { expect, test } from "vitest";
import { en } from "./en.ts";
import { vi } from "./vi.ts";

test("both languages have the same strings with the same values to fill in", () => {
  expect(Object.keys(vi).toSorted()).toEqual(Object.keys(en).toSorted());
  const holes = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).toSorted();
  for (const [key, text] of Object.entries(en)) expect(holes(vi[key as keyof typeof en]), key).toEqual(holes(text));
});
