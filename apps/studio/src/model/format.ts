// Lightweight, deterministic formatter for Studio's code pane (.json, .ts, .tsx, .js, .jsx).
// Zero external dependencies so the Studio bundle stays small.

export type FormatResult = { ok: true; text: string } | { ok: false; error: string };

const JSON_EXT = /\.json$/i;
const SCRIPT_EXT = /\.(?:[cm]?[jt]sx?)$/i;
const DEFAULT_MAX_WIDTH = 80;

/** Returns whether `path` is a file type the built-in formatter supports. */
export function canFormatFile(path: string | null | undefined): boolean {
  return !!path && (JSON_EXT.test(path) || SCRIPT_EXT.test(path));
}

/** Formats `text` according to `path`'s extension. Never mutates strings or comments. */
export function formatCode(text: string, path: string, maxWidth = DEFAULT_MAX_WIDTH): FormatResult {
  if (JSON_EXT.test(path)) {
    try {
      return { ok: true, text: `${JSON.stringify(JSON.parse(text), null, 2)}\n` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (SCRIPT_EXT.test(path)) {
    return { ok: true, text: formatScript(text, maxWidth) };
  }
  return { ok: true, text };
}

// ---- Script (.ts / .tsx / .js / .jsx) formatter ----

interface SpanCandidate {
  kind: "object" | "import" | "call";
  open: number;
  close: number;
  commas: number[];
}

/** Keywords whose `(...)` is control flow, not a function call argument list. */
const CONTROL_KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "with"]);

/**
 * Finds the outermost expandable `{ ... }` (object literal or named import/export list) or `(...)`
 * (multi-argument call) on a single code line, ignoring anything inside strings, template literals,
 * regexes, and comments.
 */
function findExpandableSpan(line: string): SpanCandidate | null {
  interface Frame {
    ch: "{" | "(" | "[";
    open: number;
    commas: number[];
    hasColon: boolean;
    hasSemi: boolean;
    ternaryDepth: number;
    isCall: boolean;
    isImport: boolean;
  }
  const stack: Frame[] = [];
  const tplStack: boolean[] = [];
  let quote: '"' | "'" | "`" | null = null;
  let bestObj: SpanCandidate | null = null;
  let bestCall: SpanCandidate | null = null;

  const isWord = (c: string | undefined) => !!c && /[\w$]/.test(c);
  const wordBefore = (idx: number): string => {
    let end = idx - 1;
    while (end >= 0 && line[end] === " ") end--;
    let start = end;
    while (start >= 0 && isWord(line[start])) start--;
    return line.slice(start + 1, end + 1);
  };
  const charBefore = (idx: number): string => {
    let i = idx - 1;
    while (i >= 0 && line[i] === " ") i--;
    return i >= 0 ? line[i]! : "";
  };

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    const next = line[i + 1];

    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (quote === "`" && ch === "$" && next === "{") {
        tplStack.push(true);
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

    if (ch === "{" || ch === "(" || ch === "[") {
      if (ch === "{") tplStack.push(false);
      let isCall = false;
      let isImport = false;
      if (ch === "(") {
        const before = charBefore(i);
        const word = wordBefore(i);
        isCall = (isWord(before) || before === ")" || before === "]") && !CONTROL_KEYWORDS.has(word);
      } else if (ch === "{") {
        const word = wordBefore(i);
        isImport = word === "import" || word === "export" || word === "type";
      }
      stack.push({ ch, open: i, commas: [], hasColon: false, hasSemi: false, ternaryDepth: 0, isCall, isImport });
      continue;
    }

    if (ch === "}" || ch === ")" || ch === "]") {
      if (ch === "}" && tplStack.pop() === true) {
        quote = "`";
        continue;
      }
      const frame = stack.pop();
      if (!frame) continue;
      const body = line.slice(frame.open + 1, i).trim();
      if (!body || frame.hasSemi) continue;

      if (frame.ch === "{" && ch === "}") {
        if (frame.hasColon) {
          // Prefer the outermost/widest object literal on the line.
          if (!bestObj || i - frame.open > bestObj.close - bestObj.open) {
            bestObj = { kind: "object", open: frame.open, close: i, commas: frame.commas };
          }
        } else if (frame.isImport && frame.commas.length >= 2) {
          if (!bestObj || i - frame.open > bestObj.close - bestObj.open) {
            bestObj = { kind: "import", open: frame.open, close: i, commas: frame.commas };
          }
        }
      } else if (frame.ch === "(" && ch === ")" && frame.isCall && frame.commas.length >= 2) {
        // Avoid expanding inside a JSX opening tag (`<view y={interpolate(...)}>`); JSX tags are kept intact.
        const beforeTag = line.slice(0, frame.open);
        const inJsxAttr = /<[A-Za-z][\w.-]*\s+[^>]*$/.test(beforeTag);
        if (!inJsxAttr && (!bestCall || i - frame.open > bestCall.close - bestCall.open)) {
          bestCall = { kind: "call", open: frame.open, close: i, commas: frame.commas };
        }
      }
      continue;
    }

    const top = stack.at(-1);
    if (top) {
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

  return bestObj ?? bestCall;
}

/** Normalizes spacing right after the top-level `:` of an object property (`x:1` -> `x: 1`), outside strings. */
function normalizeObjectEntry(entry: string): string {
  const trimmed = entry.trim();
  let quote: '"' | "'" | "`" | null = null;
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === ":" && depth === 0) {
      const key = trimmed.slice(0, i).trimEnd();
      const val = trimmed.slice(i + 1).trimStart();
      return val ? `${key}: ${val}` : trimmed;
    }
  }
  return trimmed;
}

/** Expands one long line if it contains an object literal, import list, or multi-arg call. */
function expandLine(line: string, maxWidth: number): string[] {
  if (line.length <= maxWidth) return [line];
  const lead = /^[ \t]*/.exec(line)![0];
  const span = findExpandableSpan(line);
  if (!span) return [line];

  const items: string[] = [];
  let start = span.open + 1;
  for (const comma of span.commas) {
    const part = line.slice(start, comma).trim();
    if (part) items.push(span.kind === "object" ? normalizeObjectEntry(part) : part);
    start = comma + 1;
  }
  const tail = line.slice(start, span.close).trim();
  if (tail) items.push(span.kind === "object" ? normalizeObjectEntry(tail) : tail);
  if (!items.length) return [line];

  const before = line.slice(0, span.open + 1).trimEnd();
  const after = line.slice(span.close);
  const innerIndent = `${lead}  `;
  const out = [before, ...items.map((item) => `${innerIndent}${item},`), `${lead}${after}`];
  return out;
}

interface ScanState {
  inBlockComment: boolean;
  /** Depth of active template literals; each entry stores brace nesting inside `${...}` (null when in text). */
  tplBraces: (number | null)[];
  /** Inside a multi-line JSX opening tag's attribute list (before its closing `>` or `/>`). */
  inJsxOpenTag: boolean;
}

/**
 * Scans a single code line outside strings/comments to report:
 * - whether the line started inside a multi-line template literal body or block comment,
 * - the line's leading closers, and all bracket/JSX opens & closes on the line.
 */
function scanLineDelimiters(line: string, state: ScanState): {
  inTemplateText: boolean;
  inBlockComment: boolean;
  inJsxOpenTag: boolean;
  tokens: { kind: "open" | "close"; ch: "{" | "(" | "[" | "<" }[];
  leadingCloseCount: number;
} {
  const startedInBlock = state.inBlockComment;
  const startedInTemplate = state.tplBraces.length > 0 && state.tplBraces.at(-1) === null;
  const startedInJsxTag = state.inJsxOpenTag;
  const tokens: { kind: "open" | "close"; ch: "{" | "(" | "[" | "<" }[] = [];
  let leadingCloseCount = 0;
  let seenNonCloser = false;
  let quote: '"' | "'" | null = null;
  let jsxBraceDepth = 0;
  const trimmedStart = line.length - line.trimStart().length;

  // Detect pure JSX closing tag at the start of the line (`</Tag>` or `</>`).
  let i = trimmedStart;
  if (!startedInBlock && !startedInTemplate && !startedInJsxTag) {
    const jsxClose = /^<\/(?:[A-Za-z][\w.-]*)?\s*>/.exec(line.slice(i));
    if (jsxClose) {
      tokens.push({ kind: "close", ch: "<" });
      leadingCloseCount++;
      i += jsxClose[0].length;
    }
  }

  for (; i < line.length; i++) {
    const ch = line[i]!;
    const next = line[i + 1];

    if (state.inBlockComment) {
      if (ch === "*" && next === "/") {
        state.inBlockComment = false;
        i++;
      }
      continue;
    }

    // Inside template literal text (not inside `${...}`).
    if (state.tplBraces.length > 0 && state.tplBraces.at(-1) === null) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === "$" && next === "{") {
        state.tplBraces[state.tplBraces.length - 1] = 0;
        i++;
        continue;
      }
      if (ch === "`") {
        state.tplBraces.pop();
      }
      continue;
    }

    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === "/" && next === "/") break;
    if (ch === "/" && next === "*") {
      state.inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      seenNonCloser = true;
      continue;
    }
    if (ch === "`") {
      state.tplBraces.push(null);
      seenNonCloser = true;
      continue;
    }

    // Inside a multi-line JSX opening tag: wait for its closing `>` or `/>` at brace depth 0.
    if (state.inJsxOpenTag) {
      if (ch === "{") jsxBraceDepth++;
      else if (ch === "}" && jsxBraceDepth > 0) jsxBraceDepth--;
      else if (jsxBraceDepth === 0 && ch === ">") {
        state.inJsxOpenTag = false;
        if (line[i - 1] === "/") tokens.push({ kind: "close", ch: "<" });
      }
      seenNonCloser = true;
      continue;
    }

    // Track `{` / `}` inside `${...}` before treating as outer code braces.
    if (state.tplBraces.length > 0 && state.tplBraces.at(-1) !== null) {
      if (ch === "{") {
        state.tplBraces[state.tplBraces.length - 1]!++;
        seenNonCloser = true;
        continue;
      }
      if (ch === "}") {
        const d = state.tplBraces.at(-1)!;
        if (d === 0) {
          state.tplBraces[state.tplBraces.length - 1] = null;
          continue;
        }
        state.tplBraces[state.tplBraces.length - 1] = d - 1;
        seenNonCloser = true;
        continue;
      }
    }

    if (ch === "{" || ch === "(" || ch === "[") {
      tokens.push({ kind: "open", ch });
      seenNonCloser = true;
      continue;
    }
    if (ch === "}" || ch === ")" || ch === "]") {
      const match = ch === "}" ? "{" : ch === ")" ? "(" : "[";
      tokens.push({ kind: "close", ch: match });
      if (!seenNonCloser) leadingCloseCount++;
      continue;
    }

    if (ch === "<") {
      // JSX fragment open `<>`
      if (next === ">") {
        tokens.push({ kind: "open", ch: "<" });
        seenNonCloser = true;
        i++;
        continue;
      }
      // JSX closing tag `</Tag>` or `</>` later on the line (e.g. `<text>hi</text>`)
      if (next === "/") {
        const closeMatch = /^<\/(?:[A-Za-z][\w.-]*)?\s*>/.exec(line.slice(i));
        if (closeMatch) {
          tokens.push({ kind: "close", ch: "<" });
          i += closeMatch[0].length - 1;
          continue;
        }
      }
      // JSX opening tag at start of expression/line (not generic type `<T>` or `<` comparison).
      const prevNonSpace = line.slice(0, i).trimEnd().at(-1);
      const jsxBoundary = !prevNonSpace || prevNonSpace === "(" || prevNonSpace === "{" || prevNonSpace === ":" || prevNonSpace === "," || prevNonSpace === "?" || prevNonSpace === ">";
      if (jsxBoundary && /[A-Za-z]/.test(next ?? "")) {
        const rest = line.slice(i);
        const tagEnd = findJsxTagEnd(rest);
        if (tagEnd) {
          if (!tagEnd.selfClosing) tokens.push({ kind: "open", ch: "<" });
          seenNonCloser = true;
          i += tagEnd.end;
          continue;
        }
        // Multi-line JSX opening tag whose attributes continue onto the next line.
        tokens.push({ kind: "open", ch: "<" });
        state.inJsxOpenTag = true;
        seenNonCloser = true;
        break;
      }
    }

    if (ch !== " " && ch !== "\t") seenNonCloser = true;
  }

  return {
    inTemplateText: startedInTemplate,
    inBlockComment: startedInBlock,
    inJsxOpenTag: startedInJsxTag,
    tokens,
    leadingCloseCount,
  };
}

/** Finds the closing `>` or `/>` of a JSX opening tag on the same line, respecting quotes and `{...}`. */
function findJsxTagEnd(text: string): { end: number; selfClosing: boolean } | null {
  let quote: '"' | "'" | null = null;
  let braceDepth = 0;
  for (let i = 1; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (braceDepth === 0 && ch === ">") {
      return { end: i, selfClosing: text[i - 1] === "/" };
    }
  }
  return null;
}

/** Re-indents a script to consistent 2-space indentation while preserving multi-line templates and comments. */
function normalizeIndentation(lines: readonly string[]): string[] {
  const state: ScanState = { inBlockComment: false, tplBraces: [], inJsxOpenTag: false };
  const stack: { ch: "{" | "(" | "[" | "<"; indentBefore: number }[] = [];
  const out: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    const scan = scanLineDelimiters(raw, state);

    // Never alter whitespace inside a multi-line template literal body.
    if (scan.inTemplateText) {
      out.push(raw);
      continue;
    }

    if (!trimmed) {
      out.push("");
      continue;
    }

    const baseIndent = stack.length ? stack.at(-1)!.indentBefore + 1 : 0;

    // Lines inside a multi-line block comment keep clean JSDoc ` *` alignment.
    if (scan.inBlockComment) {
      const prefix = "  ".repeat(baseIndent);
      out.push(trimmed.startsWith("*") ? `${prefix} ${trimmed}` : `${prefix}${trimmed}`);
      continue;
    }

    // Pop leading closers first to determine this line's indent level.
    let emitIndent = baseIndent;
    let idx = 0;
    while (idx < scan.leadingCloseCount) {
      const tk = scan.tokens[idx]!;
      idx++;
      if (tk.kind === "close") {
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s]!.ch === tk.ch) {
            emitIndent = stack[s]!.indentBefore;
            stack.splice(s, 1);
            break;
          }
        }
      }
    }

    // Process remaining openers/closers on the line.
    for (; idx < scan.tokens.length; idx++) {
      const tk = scan.tokens[idx]!;
      if (tk.kind === "open") {
        stack.push({ ch: tk.ch, indentBefore: emitIndent });
      } else {
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s]!.ch === tk.ch) {
            stack.splice(s, 1);
            break;
          }
        }
      }
    }

    out.push(`${"  ".repeat(emitIndent)}${trimmed}`);
  }

  return out;
}

/** Formats TypeScript / TSX / JavaScript source deterministically with 2-space indentation. */
function formatScript(source: string, maxWidth: number): string {
  const normalized = source.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return normalized ? "\n" : "";

  // Pass 1: Normalize indentation first so line lengths reflect true nesting before expanding.
  let lines = normalizeIndentation(normalized.split("\n"));

  // Pass 2: Iteratively expand long single-line object literals / imports / calls (> maxWidth).
  for (let pass = 0; pass < 4; pass++) {
    const state: ScanState = { inBlockComment: false, tplBraces: [], inJsxOpenTag: false };
    let changed = false;
    const next: string[] = [];
    for (const line of lines) {
      const scan = scanLineDelimiters(line, state);
      if (scan.inTemplateText || scan.inBlockComment || scan.inJsxOpenTag || line.trimStart().startsWith("//")) {
        next.push(line);
        continue;
      }
      const expanded = expandLine(line, maxWidth);
      if (expanded.length > 1) changed = true;
      next.push(...expanded);
    }
    lines = next;
    if (!changed) break;
  }

  // Pass 3: Re-normalize indentation cleanly after expansions.
  lines = normalizeIndentation(lines);

  // Pass 4: Collapse runs of 3+ blank lines to a single blank line (outside template literals).
  const state: ScanState = { inBlockComment: false, tplBraces: [], inJsxOpenTag: false };
  const cleaned: string[] = [];
  let blanks = 0;
  for (const line of lines) {
    const scan = scanLineDelimiters(line, state);
    if (scan.inTemplateText) {
      blanks = 0;
      cleaned.push(line);
      continue;
    }
    if (!line.trim()) {
      blanks++;
      if (blanks <= 1 && cleaned.length > 0) cleaned.push("");
    } else {
      blanks = 0;
      cleaned.push(line.trimEnd());
    }
  }
  while (cleaned.length > 0 && cleaned.at(-1) === "") cleaned.pop();
  return `${cleaned.join("\n")}\n`;
}
