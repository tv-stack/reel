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

interface ObjectSpan {
  /** Index of `{` in the logical line. */
  open: number;
  /** Index of matching `}` in the logical line. */
  close: number;
  /** Indices of top-level `,` inside `{ ... }` (at depth 1). */
  commas: number[];
}

/**
 * Finds the best single-line object literal `{ key: value, ... }` in `line` (ignoring braces inside
 * strings, template literals, and comments, and skipping statement blocks or import lists).
 */
function findSingleLineObject(line: string): ObjectSpan | null {
  interface Frame {
    open: number;
    commas: number[];
    hasColon: boolean;
    hasSemi: boolean;
    ternaryDepth: number;
    parenBase: number;
    bracketBase: number;
  }
  const stack: Frame[] = [];
  const braceStack: ("obj" | "tpl")[] = [];
  let best: ObjectSpan | null = null;
  let quote: '"' | "'" | "`" | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    const next = line[i + 1];

    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (quote === "`" && ch === "$" && next === "{") {
        braceStack.push("tpl");
        quote = null;
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === "/" && next === "/") break;
    if (ch === "/" && next === "*") {
      const end = line.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }

    if (ch === "(") {
      parenDepth++;
      continue;
    }
    if (ch === ")") {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (ch === "[") {
      bracketDepth++;
      continue;
    }
    if (ch === "]") {
      if (bracketDepth > 0) bracketDepth--;
      continue;
    }

    if (ch === "{") {
      braceStack.push("obj");
      stack.push({ open: i, commas: [], hasColon: false, hasSemi: false, ternaryDepth: 0, parenBase: parenDepth, bracketBase: bracketDepth });
      continue;
    }
    if (ch === "}") {
      const kind = braceStack.pop();
      if (kind === "tpl") {
        quote = "`";
        continue;
      }
      const frame = stack.pop();
      if (!frame) continue;
      const body = line.slice(frame.open + 1, i);
      if (frame.hasColon && !frame.hasSemi && body.trim().length > 0 && stack.length === 0) {
        if (!best || i - frame.open > best.close - best.open) {
          best = { open: frame.open, close: i, commas: frame.commas };
        }
      }
      continue;
    }

    // Track top-level separators inside the innermost open `{ ... }` (at the same `()`/`[]` depth it opened).
    const top = stack.at(-1);
    if (top && parenDepth === top.parenBase && bracketDepth === top.bracketBase) {
      if (ch === ";") top.hasSemi = true;
      else if (ch === "?") top.ternaryDepth++;
      else if (ch === ":") {
        if (top.ternaryDepth > 0) top.ternaryDepth--;
        else top.hasColon = true;
      } else if (ch === ",") {
        top.ternaryDepth = 0;
        top.commas.push(i);
      }
    }
  }
  return best;
}

const skipSpaces = (s: string, from: number, limit = s.length): number => {
  let i = from;
  while (i < limit && s[i] === " ") i++;
  return i;
};

/**
 * Soft-wraps code into visual rows that fit within `width`:
 * - When a long logical line contains an object literal `{ key: value, ... }`, breaks cleanly after
 *   `{` and `,` (keeping each `key: value` pair together when it fits), indents continuation rows by
 *   `leadingIndent + 2` spaces, and places the closing `}` / `});` on its own row aligned with
 *   `leadingIndent`.
 * - For other long lines, continuation rows get a hanging indent matching the logical line's leading
 *   whitespace + 2 spaces (clamped to 40% of `width`), preferring `, ` / `; ` / `{ ` / `( ` / `[ `,
 *   then whitespace, then punctuation, falling back to character wrapping for overlong single tokens.
 */
export function wrapCodeLines(text: string, measure: MeasureText, width: number): { rows: VisualRow[]; firstRowOfLine: number[] } {
  const rows: VisualRow[] = [];
  const firstRowOfLine: number[] = [];
  const paragraphs = text.split("\n");
  let paraStart = 0;

  const pushWrapped = (
    paragraph: string,
    segStart: number,
    segEnd: number,
    line: number,
    leadLen: number,
    firstRow: boolean,
    firstIndentPx: number,
    contIndentPx: number,
  ): boolean => {
    let col = segStart;
    let isFirst = firstRow;
    let atStartOfSeg = true;

    while (col < segEnd) {
      const indentPx = atStartOfSeg ? firstIndentPx : contIndentPx;
      const avail = Math.max(measure("0"), width - indentPx);
      const rest = paragraph.slice(col, segEnd);
      if (measure(rest.trimEnd()) <= avail) {
        rows.push({
          start: paraStart + col,
          end: paraStart + segEnd,
          text: rest,
          line,
          first: isFirst,
          colStart: col,
          colEnd: segEnd,
          indentPx,
        });
        return false;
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
      const minContent = isFirst ? Math.min(leadLen, maxCut - 1) : 0;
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
      atStartOfSeg = false;
    }
    return isFirst;
  };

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
    const maxIndent = Math.max(0, Math.floor(width * 0.4));
    const baseIndent = Math.min(measure(lead), maxIndent);
    const contIndent = Math.min(measure(`${lead}  `), maxIndent);
    const obj = findSingleLineObject(paragraph);

    if (obj) {
      // 1. Prefix up to and including `{` plus any trailing spaces right after `{`.
      const bodyStart = skipSpaces(paragraph, obj.open + 1, obj.close);
      let isFirst = pushWrapped(paragraph, 0, bodyStart, line, lead.length, true, 0, contIndent);

      // 2. Partition top-level object entries `[start, end)` so each `key: value,` stays intact.
      const items: { start: number; end: number }[] = [];
      let cur = bodyStart;
      for (const comma of obj.commas) {
        const end = skipSpaces(paragraph, comma + 1, obj.close);
        if (end > cur) items.push({ start: cur, end });
        cur = end;
      }
      if (cur < obj.close) items.push({ start: cur, end: obj.close });

      // Pack whole `key: value,` items onto continuation rows at `contIndent` (`leadingIndent + 2`).
      const innerAvail = Math.max(measure("0"), width - contIndent);
      let runStart = -1;
      let runEnd = -1;
      const flushRun = () => {
        if (runStart < 0 || runStart >= runEnd) return;
        rows.push({
          start: paraStart + runStart,
          end: paraStart + runEnd,
          text: paragraph.slice(runStart, runEnd),
          line,
          first: isFirst,
          colStart: runStart,
          colEnd: runEnd,
          indentPx: contIndent,
        });
        isFirst = false;
        runStart = -1;
        runEnd = -1;
      };

      for (const item of items) {
        if (runStart >= 0 && measure(paragraph.slice(runStart, item.end).trimEnd()) <= innerAvail) {
          runEnd = item.end;
          continue;
        }
        flushRun();
        if (measure(paragraph.slice(item.start, item.end).trimEnd()) <= innerAvail) {
          runStart = item.start;
          runEnd = item.end;
        } else {
          // Single property exceeds `innerAvail`: wrap it cleanly inside `contIndent`.
          isFirst = pushWrapped(paragraph, item.start, item.end, line, 0, isFirst, contIndent, contIndent);
        }
      }
      flushRun();

      // 3. Closing `}` / `});` (and any trailing code/comment) aligned with `leadingIndent`.
      pushWrapped(paragraph, obj.close, paragraph.length, line, 0, isFirst, baseIndent, contIndent);
    } else {
      pushWrapped(paragraph, 0, paragraph.length, line, lead.length, true, 0, contIndent);
    }

    paraStart = paraEnd + 1;
  }

  return { rows, firstRowOfLine };
}

/**
 * Character index in the document for horizontal coordinate `x` (relative to the text origin) on
 * visual row `rowIdx`. On a soft-wrapped row (`row.end === next.start`), clamps before `next.start`
 * so clicks past the row's end and Up/Down arrow navigation stay on `rowIdx`.
 */
export function indexAtVisualRow(rows: readonly VisualRow[], rowIdx: number, x: number, measure: MeasureText): number {
  const idx = Math.max(0, Math.min(rows.length - 1, rowIdx));
  const row = rows[idx]!;
  const next = rows[idx + 1];
  const localX = Math.max(0, x - row.indentPx);
  const stops = boundaries(row.text);
  const wrapped = !!next && next.line === row.line;
  let limit = row.text.length;
  if (wrapped) {
    const trimmed = row.text.trimEnd().length;
    limit = trimmed < row.text.length ? trimmed : (stops[stops.length - 2] ?? 0);
  }
  let best = 0;
  let bestDist = Infinity;
  for (const stop of stops) {
    if (stop > limit) break;
    const dist = Math.abs(measure(row.text.slice(0, stop)) - localX);
    if (dist < bestDist) {
      best = stop;
      bestDist = dist;
    }
  }
  return row.start + best;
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
