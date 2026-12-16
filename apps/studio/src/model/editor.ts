// Small text arithmetic of the code pane.
import { boundaries, type MeasureText } from "@tv-ui/core";
import type { Token } from "./tokens.ts";

export interface VisualRow {
  /** Character start index in the whole document. */
  start: number;
  /** Character end index in the whole document. */
  end: number;
  /** Drawn text of this visual row (`text.slice(start, end)`). */
  text: string;
  /** 1-based logical line number. */
  line: number;
  /** True on the first visual row of a logical line; false on wrapped continuation rows. */
  first: boolean;
  /** Character start offset inside the logical line. */
  colStart: number;
  /** Character end offset inside the logical line. */
  colEnd: number;
  /** Hanging indentation offset in pixels (0 on the first visual row of a logical line). */
  indentPx: number;
}

export const linesOf = (text: string): number => text.split("\n").length;

/**
 * Soft-wraps code into visual rows that fit within `width`:
 * - Continuation rows get a hanging indent matching the logical line's leading whitespace + 2 spaces
 *   (clamped to 40% of `width` so narrow panes keep room for code).
 * - Prefers breaking after `, ` / `; ` / `{ ` / `( ` / `[ ` so function and object arguments stay intact,
 *   then whitespace, then punctuation, falling back to character wrapping for overlong single tokens.
 */
export function wrapCodeLines(text: string, measure: MeasureText, width: number): { rows: VisualRow[]; firstRowOfLine: number[] } {
  const rows: VisualRow[] = [];
  const firstRowOfLine: number[] = [];
  const paragraphs = text.split("\n");
  let paraStart = 0;

  for (let p = 0; p < paragraphs.length; p++) {
    const paragraph = paragraphs[p]!;
    const paraEnd = paraStart + paragraph.length;
    const line = p + 1;
    firstRowOfLine.push(rows.length);

    if (width <= 0 || measure(paragraph) <= width) {
      rows.push({ start: paraStart, end: paraEnd, text: paragraph, line, first: true, colStart: 0, colEnd: paragraph.length, indentPx: 0 });
      paraStart = paraEnd + 1;
      continue;
    }

    const lead = /^[ \t]*/.exec(paragraph)![0];
    const contIndent = Math.min(measure(`${lead}  `), Math.max(0, Math.floor(width * 0.4)));
    let col = 0;
    let isFirst = true;

    while (col < paragraph.length) {
      const indentPx = isFirst ? 0 : contIndent;
      const avail = Math.max(measure("0"), width - indentPx);
      const rest = paragraph.slice(col);
      if (measure(rest) <= avail) {
        rows.push({ start: paraStart + col, end: paraEnd, text: rest, line, first: isFirst, colStart: col, colEnd: paragraph.length, indentPx });
        break;
      }

      // Binary search for the longest whole-character prefix that fits within `avail`.
      const stops = boundaries(rest);
      let fit = 1;
      let lo = 1;
      let hi = stops.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (measure(rest.slice(0, stops[mid])) <= avail) {
          fit = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      const maxCut = stops[fit]!;
      const minContent = isFirst ? Math.min(lead.length, maxCut - 1) : 0;
      const cut = pickBreak(rest, maxCut, minContent);
      rows.push({
        start: paraStart + col,
        end: paraStart + col + cut,
        text: rest.slice(0, cut),
        line,
        first: isFirst,
        colStart: col,
        colEnd: col + cut,
        indentPx,
      });
      col += cut;
      isFirst = false;
    }

    paraStart = paraEnd + 1;
  }

  return { rows, firstRowOfLine };
}

/** Picks a clean wrap boundary `<= maxCut` (preferring `, ` / `; ` / `{ ` / `( `, then whitespace, then punctuation, then `maxCut`). */
function pickBreak(rest: string, maxCut: number, minContent: number): number {
  const minPreferred = minContent + Math.floor((maxCut - minContent) * 0.45);
  const consumeSpaces = (at: number) => {
    let end = at;
    while (end < rest.length && rest[end] === " ") end++;
    return end;
  };

  // 1. Prefer breaking right after a list/object delimiter followed by space (keeps `key: value,` intact).
  for (let i = Math.min(maxCut, rest.length - 1); i > minPreferred; i--) {
    const prev = rest[i - 1];
    if ((prev === "," || prev === ";" || prev === "{" || prev === "(" || prev === "[") && rest[i] === " ") {
      return consumeSpaces(i + 1);
    }
  }

  // 2. Next prefer any whitespace boundary inside the fitting range.
  for (let i = maxCut; i > minContent; i--) {
    if (i < rest.length && /\s/.test(rest[i]!) && !/\s/.test(rest[i - 1]!)) {
      return consumeSpaces(i);
    }
    if (/\s/.test(rest[i - 1]!) && (i - 1 > minContent)) {
      return consumeSpaces(i);
    }
  }

  // 3. For long expressions without spaces, prefer breaking after a punctuation delimiter.
  for (let i = maxCut - 1; i > minPreferred; i--) {
    const ch = rest[i - 1]!;
    if (ch === "," || ch === ";" || ch === "(" || ch === "{" || ch === "[" || ch === "." || ch === "/") {
      return i;
    }
  }

  // 4. Fallback: character wrap at the exact fitting boundary.
  return maxCut;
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
