// @js-stack/reel/layout on props objects, with a stage whose text measure is simple arithmetic
// (each character half the font size wide, a line 1.2 times the font size high). The browser
// tests draw the same helpers on real nodes in each adapter.
import { describe, expect, it } from "vitest";
import type { Stage } from "../src/index.ts";
import { boxOf, centerIn, row, stack, type ItemProps } from "../src/layout.ts";

const stage = {
  measure(text: string, style: { fontSize?: number; lineHeight?: number; maxWidth?: number; maxLines?: number } = {}) {
    const size = style.fontSize ?? 24;
    const width = text.length * size * 0.5;
    const lines = style.maxWidth && style.maxLines !== 1 ? Math.ceil(width / style.maxWidth) : 1;
    return { width: Math.min(width, style.maxWidth || width), height: lines * (style.lineHeight || size * 1.2), lines: [] };
  },
} as unknown as Stage;

describe("layout", () => {
  it("measures texts, boxes and plain boxes", () => {
    expect(boxOf(stage, { x: 10, y: 20, text: "abcd", fontSize: 10 })).toEqual({ x: 10, y: 20, w: 20, h: 12 });
    expect(boxOf(stage, { x: 1, y: 2, w: 30, h: 40 })).toEqual({ x: 1, y: 2, w: 30, h: 40 });
    // A text with a w keeps it; wrapped, it is as tall as its lines.
    expect(boxOf(stage, { text: "abcdefgh", fontSize: 10, w: 20, wrap: true })).toMatchObject({ w: 20, h: 24 });
  });

  it("stacks items centered on a box, with a gap per pair", () => {
    const title: ItemProps = { text: "Title", fontSize: 40 };
    const tag: ItemProps = { text: "tag", fontSize: 20 };
    const bar: ItemProps = { w: 100, h: 10 };
    const p = stack(stage, [title, tag, bar], { x: 300, gap: [10, 20], centerOn: { x: 0, y: 100, w: 200, h: 300 } });
    // 48 + 10 + 24 + 20 + 10 = 112 high, centered on 100..400.
    expect(p).toMatchObject({ x: 300, w: 100, h: 112, y: 194 });
    expect([title, tag, bar].map((i) => [i.x, i.y])).toEqual([[300, 194], [300, 252], [300, 296]]);
    expect(p.y + p.h / 2).toBe(250);
  });

  it("puts items in a row with their middles in line, and centers a label in a box", () => {
    const badge = { w: 60, h: 32 };
    const label = { text: "/ 10", fontSize: 20 };
    const r = row(stage, [badge, label], { gap: 10, x: 0, y: 0 });
    expect(r).toMatchObject({ w: 110, h: 32 });
    expect(label).toMatchObject({ x: 70, y: 4 });
    const score = { text: "8.7", fontSize: 20 };
    centerIn(stage, score, badge);
    expect(score).toMatchObject({ x: 15, y: 4 });
    const across = { text: "ab", fontSize: 20, x: 5, y: 7 };
    centerIn(stage, across, { x: 0, y: 0, w: 100, h: 100 }, { axis: "x" });
    expect(across).toMatchObject({ x: 40, y: 7 });
  });

  it("starts from the first item when no place is given", () => {
    const a = { x: 50, y: 60, w: 10, h: 10 };
    const b = { w: 10, h: 10 };
    stack(stage, [a, b], { gap: 5 });
    expect(b).toMatchObject({ x: 50, y: 75 });
  });
});
