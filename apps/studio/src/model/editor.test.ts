import { expect, test } from "vitest";
import { indentAfter, linesOf, reveal } from "./editor.ts";

test("a new line keeps the indent, and goes deeper after an open bracket", () => {
  expect(indentAfter("  const a = 1;", 14)).toBe("  ");
  expect(indentAfter("a\n  f({", 7)).toBe("    ");
  expect(indentAfter("", 0)).toBe("");
  expect(indentAfter("    x", 2)).toBe("  ");
});
test("lines are counted, and revealing moves as little as it takes", () => {
  expect(linesOf("a\nb\n")).toBe(3);
  expect(reveal(0, 50, 60, 100, 10)).toBe(0);
  expect(reveal(0, 150, 160, 100, 10)).toBe(70);
  expect(reveal(100, 50, 60, 100, 10)).toBe(40);
  expect(reveal(5, 0, 10, 100, 10)).toBe(0);
});
