import { wrapLines } from "@tv-ui/core";
import { expect, test } from "vitest";
import { indentAfter, linesOf, mapVisualLines, reveal, sliceTokens } from "./editor.ts";
import { tokenizeLine } from "./tokens.ts";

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

test("wrapped visual rows map back to logical line numbers and slice syntax tokens cleanly", () => {
  const measure = (s: string) => s.length * 10;
  const line1 = 'const msg = "hello world from reel";';
  const line2 = "superLongIdentifierWithoutSpaces";
  const line3 = "const ok = 1;";
  const doc = `${line1}\n${line2}\n${line3}`;
  // Width 180 => 18 chars max: line1 wraps at word boundaries, line2 falls back to char wrap, line3 fits.
  const wrapped = wrapLines(doc, measure, 180);
  const { rows, firstRowOfLine } = mapVisualLines(wrapped);

  expect(rows.length).toBeGreaterThan(3);
  expect(rows[0]).toMatchObject({ line: 1, first: true, colStart: 0 });
  expect(rows[1]).toMatchObject({ line: 1, first: false });
  expect(rows.filter((r) => r.line === 1).map((r) => r.text).join("")).toBe(line1);
  // Single overlong token falls back to character wrapping.
  const line2Rows = rows.filter((r) => r.line === 2);
  expect(line2Rows.length).toBeGreaterThan(1);
  expect(line2Rows[0]!.first).toBe(true);
  expect(line2Rows.slice(1).every((r) => !r.first)).toBe(true);
  expect(line2Rows.map((r) => r.text).join("")).toBe(line2);
  // Line 3 starts after all wrapped rows of lines 1 & 2.
  const line3Idx = firstRowOfLine[2]!;
  expect(rows[line3Idx]).toMatchObject({ line: 3, first: true, text: line3 });

  // String token split across wrapped rows of line 1 retains its "string" kind on continuation rows.
  const line1Tokens = tokenizeLine(line1, "code").tokens;
  const contRow = rows[1]!;
  const contTokens = sliceTokens(line1Tokens, contRow.colStart, contRow.colEnd);
  expect(contTokens.some((tk) => tk.kind === "string")).toBe(true);
});
