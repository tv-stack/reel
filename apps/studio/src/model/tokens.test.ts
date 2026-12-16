import { expect, test } from "vitest";
import { createHighlighter, tokenizeLine } from "./tokens.ts";

const kinds = (line: string) => tokenizeLine(line, "code").tokens.filter((t) => line.slice(t.start, t.end).trim()).map((t) => [t.kind, line.slice(t.start, t.end).trim()]);

test("a line of code in its kinds", () => {
  expect(kinds(`const a = fade(10.5, "x"); // end`)).toEqual([
    ["keyword", "const"], ["plain", "a"], ["punct", "="], ["call", "fade"], ["punct", "("], ["number", "10.5"], ["punct", ","], ["string", `"x"`], ["punct", ");"], ["comment", "// end"],
  ]);
});

test("every character belongs to exactly one run", () => {
  for (const line of ["", "  <Foo bar={1}>é text</Foo>", "a /* b */ c `d ${e}` f", "'open", "\\"]) {
    const { tokens } = tokenizeLine(line, "code");
    expect(tokens.map((t) => line.slice(t.start, t.end)).join("")).toBe(line);
  }
});

test("comments and template strings go on to the next line", () => {
  const read = createHighlighter();
  const out = read(["/* one", "two */ let a = `x", "y` + 1"]);
  expect(out[1]![0]!.kind).toBe("comment");
  expect(out[2]![0]).toMatchObject({ kind: "string", start: 0, end: 2 });
});

test("an edit reads again only what it changed", () => {
  const read = createHighlighter();
  const a = read(["let a = 1", "let b = 2", "let c = 3"]);
  const b = read(["let a = 1", "// new", "let b = 2", "let c = 3"]);
  expect(b[0]).toBe(a[0]);
  expect(b[2]).toBe(a[1]);
  expect(b[3]).toBe(a[2]);
});
