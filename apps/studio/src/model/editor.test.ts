import { expect, test } from "vitest";
import { indentAfter, linesOf, reveal, sliceTokens, wrapCodeLines } from "./editor.ts";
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

test("wrapCodeLines adds hanging indentation, prefers comma/delimiter breaks, fits within width, and slices tokens", () => {
  const measure = (s: string) => s.length * 10;
  const line1 = '    barChart(stage, { name: "regions", x: 192, y: 190, w: 760, h: 380, title: "Members by region (k)", data: data.regions, from: 10 });';
  const line2 = "  superLongIdentifierWithoutAnySpacesOrCommasOrPunctuationAtAllHere";
  const line3 = "  const ok = 1;";
  const doc = `${line1}\n${line2}\n${line3}`;

  for (const width of [220, 360, 560]) {
    const { rows, firstRowOfLine } = wrapCodeLines(doc, measure, width);
    // Every single visual row's drawn text + hanging indent fits strictly within `width`.
    for (const r of rows) {
      expect(r.indentPx + measure(r.text.trimEnd())).toBeLessThanOrEqual(width);
    }
    // Continuation rows of line 1 have hanging indentation (4 + 2 = 6 spaces = 60px, clamped to 40% of width).
    const line1Rows = rows.filter((r) => r.line === 1);
    expect(line1Rows.length).toBeGreaterThan(1);
    expect(line1Rows[0]!.first).toBe(true);
    expect(line1Rows[0]!.indentPx).toBe(0);
    const expectedIndent = Math.min(measure("      "), Math.floor(width * 0.4));
    for (const cont of line1Rows.slice(1)) {
      expect(cont.first).toBe(false);
      expect(cont.indentPx).toBe(expectedIndent);
    }
    // Concatenating wrapped chunks reconstructs the exact original logical line.
    expect(line1Rows.map((r) => r.text).join("")).toBe(line1);
    // Single overlong token falls back to character wrapping without clipping.
    const line2Rows = rows.filter((r) => r.line === 2);
    expect(line2Rows.length).toBeGreaterThan(1);
    expect(line2Rows.map((r) => r.text).join("")).toBe(line2);
    // Line 3 index matches firstRowOfLine[2].
    expect(rows[firstRowOfLine[2]!]!).toMatchObject({ line: 3, first: true, text: line3, indentPx: 0 });
  }

  // At 560px (56 chars), line 1 prefers breaking cleanly after `, ` so `w: 760,` stays intact on row 1.
  const { rows: rows560 } = wrapCodeLines(line1, measure, 560);
  expect(rows560[0]!.text.trimEnd().endsWith(",")).toBe(true);
  expect(rows560[1]!.text.startsWith("w: 760")).toBe(true);

  // String token split across wrapped rows retains its "string" token kind.
  const narrow = wrapCodeLines('const msg = "hello world from reel studio";', measure, 180).rows;
  const lineTokens = tokenizeLine('const msg = "hello world from reel studio";', "code").tokens;
  const contTokens = sliceTokens(lineTokens, narrow[1]!.colStart, narrow[1]!.colEnd);
  expect(contTokens.some((tk) => tk.kind === "string")).toBe(true);
});
