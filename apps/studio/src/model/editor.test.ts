import { expect, test } from "vitest";
import { caretX, lineOf } from "@tv-ui/core";
import { indentAfter, indexAtVisualRow, linesOf, reveal, sliceTokens, wrapCodeLines } from "./editor.ts";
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

test("wrapCodeLines uses object-aware wrapping, aligns closing braces, fits within width, and slices tokens", () => {
  const measure = (s: string) => s.length * 10;
  const line1 = '    const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: data.title, fontSize: 64, fontWeight: 800, color: "#ffffff" });';
  const line2 = "  superLongIdentifierWithoutAnySpacesOrCommasOrPunctuationAtAllHere";
  const line3 = "  const ok = 1;";
  const doc = `${line1}\n${line2}\n${line3}`;

  for (const width of [260, 360, 480, 560]) {
    const { rows, firstRowOfLine } = wrapCodeLines(doc, measure, width);
    // Every single visual row's drawn text + hanging indent fits strictly within `width`.
    for (const r of rows) {
      expect(r.indentPx + measure(r.text.trimEnd())).toBeLessThanOrEqual(width);
    }
    const line1Rows = rows.filter((r) => r.line === 1);
    expect(line1Rows.length).toBeGreaterThanOrEqual(3);
    expect(line1Rows[0]!.first).toBe(true);
    expect(line1Rows[0]!.indentPx).toBe(0);

    // Opening prefix breaks cleanly after `{`.
    const openRowIdx = line1Rows.findIndex((r) => r.text.trimEnd().endsWith("{"));
    expect(openRowIdx).toBeGreaterThanOrEqual(0);

    // Property continuation rows are indented by `leadingIndent + 2` (4 + 2 = 6 spaces = 60px, clamped to 40%).
    const expectedBase = Math.min(measure("    "), Math.floor(width * 0.4));
    const expectedInner = Math.min(measure("      "), Math.floor(width * 0.4));
    for (const propRow of line1Rows.slice(openRowIdx + 1, -1)) {
      expect(propRow.first).toBe(false);
      expect(propRow.indentPx).toBe(expectedInner);
    }

    // Closing `});` gets its own row aligned with `leadingIndent` (4 spaces = 40px).
    const closeRow = line1Rows.at(-1)!;
    expect(closeRow.first).toBe(false);
    expect(closeRow.text).toBe("});");
    expect(closeRow.indentPx).toBe(expectedBase);

    // Concatenating wrapped chunks reconstructs the exact original logical line.
    expect(line1Rows.map((r) => r.text).join("")).toBe(line1);
    // Single overlong token falls back to character wrapping without clipping.
    const line2Rows = rows.filter((r) => r.line === 2);
    expect(line2Rows.length).toBeGreaterThan(1);
    expect(line2Rows.map((r) => r.text).join("")).toBe(line2);
    // Line 3 index matches firstRowOfLine[2].
    expect(rows[firstRowOfLine[2]!]!).toMatchObject({ line: 3, first: true, text: line3, indentPx: 0 });
  }

  // At 460px (46 chars), every `key: value` pair stays intact on its continuation row (never splits key from value).
  const { rows: rows460 } = wrapCodeLines(line1, measure, 460);
  expect(rows460[0]!.text.trimEnd()).toBe("    const heading = stage.node({");
  expect(rows460.at(-1)!.text).toBe("});");
  expect(rows460.at(-1)!.indentPx).toBe(40);
  for (const propRow of rows460.slice(1, -1)) {
    expect(propRow.indentPx).toBe(60);
    // No property row ends with a dangling `key:` separated from its value.
    expect(propRow.text.trimEnd().endsWith(":")).toBe(false);
  }

  // String token split across wrapped rows retains its "string" token kind.
  const narrow = wrapCodeLines('const msg = "hello world from reel studio";', measure, 180).rows;
  const lineTokens = tokenizeLine('const msg = "hello world from reel studio";', "code").tokens;
  const contTokens = sliceTokens(lineTokens, narrow[1]!.colStart, narrow[1]!.colEnd);
  expect(contTokens.some((tk) => tk.kind === "string")).toBe(true);
});

test("wrapCodeLines keeps nested objects intact and ignores braces in strings or statement blocks", () => {
  const measure = (s: string) => s.length * 10;
  // Nested object `config: { damping: 14 }` stays intact as one entry when it fits.
  const springLine = "      const enter = spring({ frame, fps: FPS, delay: 8, config: { damping: 14 } });";
  const springRows = wrapCodeLines(springLine, measure, 460).rows;
  expect(springRows[0]!.text.trimEnd()).toBe("      const enter = spring({");
  expect(springRows.some((r) => r.text.includes("config: { damping: 14 }"))).toBe(true);
  expect(springRows.at(-1)!.text).toBe("});");
  expect(springRows.at(-1)!.indentPx).toBe(60);
  expect(springRows.map((r) => r.text).join("")).toBe(springLine);

  // Braces inside a string literal or an arrow statement block with a ternary are NOT split as an object literal.
  const strLine = '  const note = "{ name: 1, x: 2, y: 3, z: 4, w: 5, h: 6 }";';
  const strRows = wrapCodeLines(strLine, measure, 300).rows;
  expect(strRows.map((r) => r.text).join("")).toBe(strLine);
  expect(strRows.at(-1)!.text.startsWith("}")).toBe(false);

  const stmtLine = "  const pick = (x: number) => { return x > 0 ? 100 : 200; };";
  const stmtRows = wrapCodeLines(stmtLine, measure, 340).rows;
  expect(stmtRows.map((r) => r.text).join("")).toBe(stmtLine);
  expect(stmtRows.at(-1)!.text).not.toBe("};");
});

test("caret placement, click hit-testing, and Up/Down navigation stay accurate across object-wrapped rows", () => {
  const measure = (s: string) => s.length * 10;
  const line1 = '    const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: data.title, color: "#ffffff" });';
  const line2 = "    const next = 1;";
  const doc = `${line1}\n${line2}`;
  const { rows } = wrapCodeLines(doc, measure, 420);
  expect(rows.length).toBeGreaterThanOrEqual(5);

  // Clicking at the start, middle, and past the right end of EVERY visual row lands back on that exact row.
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    // Click inside the hanging indent -> lands at row.start on row `i`.
    const leftClick = indexAtVisualRow(rows, i, 0, measure);
    expect(leftClick).toBe(row.start);
    expect(lineOf(rows, leftClick)).toBe(i);

    // Click in the middle of the row -> lands on row `i` and caretX matches the clicked column.
    const midCol = Math.floor(row.text.trimEnd().length / 2);
    const midX = row.indentPx + midCol * 10;
    const midIdx = indexAtVisualRow(rows, i, midX, measure);
    expect(lineOf(rows, midIdx)).toBe(i);
    expect(row.indentPx + caretX(row, midIdx, measure)).toBe(midX);

    // Click far past the right end -> still belongs to row `i` (never jumps onto row `i + 1`).
    const farRightIdx = indexAtVisualRow(rows, i, 999, measure);
    expect(lineOf(rows, farRightIdx)).toBe(i);
  }

  // Up/Down navigation with a large `goalX` walks cleanly through every single visual row without getting stuck.
  let focus = indexAtVisualRow(rows, 0, 999, measure);
  const goalX = 999;
  for (let i = 1; i < rows.length; i++) {
    const curRow = lineOf(rows, focus);
    expect(curRow).toBe(i - 1);
    focus = indexAtVisualRow(rows, curRow + 1, goalX, measure);
    expect(lineOf(rows, focus)).toBe(i);
  }
  for (let i = rows.length - 2; i >= 0; i--) {
    const curRow = lineOf(rows, focus);
    expect(curRow).toBe(i + 1);
    focus = indexAtVisualRow(rows, curRow - 1, goalX, measure);
    expect(lineOf(rows, focus)).toBe(i);
  }
});
