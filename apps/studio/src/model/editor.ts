// Small text arithmetic of the code pane.
import type { TextLine } from "@tv-ui/core";
import type { Token } from "./tokens.ts";

export interface VisualRow {
  /** 1-based logical line number. */
  line: number;
  /** True on the first visual row of a logical line; false on wrapped continuation rows. */
  first: boolean;
  /** Character start offset inside the logical line. */
  colStart: number;
  /** Character end offset inside the logical line. */
  colEnd: number;
  /** Drawn text of this visual row. */
  text: string;
}

export const linesOf = (text: string): number => text.split("\n").length;

/** Maps wrapped visual lines back to their 1-based logical line numbers and column ranges. */
export function mapVisualLines(visualLines: readonly TextLine[]): { rows: VisualRow[]; firstRowOfLine: number[] } {
  const rows: VisualRow[] = [];
  const firstRowOfLine: number[] = [];
  let line = 0;
  let logicalStart = 0;
  for (let i = 0; i < visualLines.length; i++) {
    const cur = visualLines[i]!;
    const isFirst = i === 0 || cur.start > visualLines[i - 1]!.end;
    if (isFirst) {
      line += 1;
      logicalStart = cur.start;
      firstRowOfLine.push(i);
    }
    const colStart = cur.start - logicalStart;
    rows.push({ line, first: isFirst, colStart, colEnd: colStart + cur.text.length, text: cur.text });
  }
  return { rows, firstRowOfLine };
}

/** Clips a logical line's syntax tokens to a visual row's `[start, end)` column range. */
export function sliceTokens(tokens: readonly Token[], start: number, end: number): Token[] {
  const out: Token[] = [];
  for (const tk of tokens) {
    if (tk.end <= start) continue;
    if (tk.start >= end) break;
    out.push({ kind: tk.kind, start: Math.max(tk.start, start) - start, end: Math.min(tk.end, end) - start });
  }
  return out;
}

/** The spaces a new line made at `at` starts with: its line's own, and two more after an open bracket. */
export function indentAfter(text: string, at: number): string {
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  const own = /^[ \t]*/.exec(line)![0];
  return /[{([]\s*$/.test(line) ? `${own}  ` : own;
}

/** The scroll that shows `from` to `to` in a view of `size`, moved as little as it takes, with `margin` around them. */
export function reveal(scroll: number, from: number, to: number, size: number, margin: number): number {
  if (from - margin < scroll) return Math.max(0, from - margin);
  if (to + margin > scroll + size) return to + margin - size;
  return scroll;
}
