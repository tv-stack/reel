// Splits a line of TypeScript, TSX or JSON into colored runs. It carries one state from line to
// line (inside a block comment or a template string), so an edit re-reads only the lines whose
// state changed. It colors; it does not parse: JSX text is read as code.

export type TokenKind = "keyword" | "string" | "number" | "comment" | "type" | "call" | "punct" | "plain";
export interface Token {
  kind: TokenKind;
  start: number;
  end: number;
}
/** What a line starts inside of. */
export type LineState = "code" | "comment" | "template";

const KEYWORDS = new Set(
  "as async await break case catch class const continue default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of readonly return satisfies static super switch this throw true try type typeof undefined var void while yield".split(" "),
);
const PATTERN =
  /(\/\/.*)|(\/\*)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(`)|(0x[\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_$][\w$]*)|([{}()[\];,.:?<>=!&|+\-*/%^~@#]+)/g;

export function tokenizeLine(line: string, state: LineState): { tokens: Token[]; state: LineState } {
  const tokens: Token[] = [];
  let at = 0;
  let inside = state;
  const push = (kind: TokenKind, start: number, end: number) => {
    const last = tokens.at(-1);
    if (last && last.kind === kind && last.end === start) last.end = end;
    else if (end > start) tokens.push({ kind, start, end });
  };
  /** Reads to the end of the template string or comment the line is in. */
  const close = (): boolean => {
    if (inside === "comment") {
      const end = line.indexOf("*/", at);
      push("comment", at, end < 0 ? line.length : end + 2);
      if (end < 0) return false;
      at = end + 2;
    } else {
      let end = at;
      while (end < line.length && line[end] !== "`") end += line[end] === "\\" ? 2 : 1;
      push("string", at, Math.min(line.length, end + 1));
      if (end >= line.length) return false;
      at = end + 1;
    }
    inside = "code";
    return true;
  };
  for (;;) {
    if (inside !== "code" && !close()) return { tokens, state: inside };
    PATTERN.lastIndex = at;
    const m = PATTERN.exec(line);
    if (!m) {
      push("plain", at, line.length);
      return { tokens, state: "code" };
    }
    push("plain", at, m.index);
    const end = m.index + m[0].length;
    at = end;
    if (m[1] !== undefined) push("comment", m.index, end);
    else if (m[2] !== undefined) {
      at = m.index;
      inside = "comment";
    } else if (m[3] !== undefined) push("string", m.index, end);
    else if (m[4] !== undefined) {
      push("string", m.index, end);
      inside = "template";
    } else if (m[5] !== undefined) push("number", m.index, end);
    else if (m[6] !== undefined) {
      const word = m[6];
      if (KEYWORDS.has(word)) push("keyword", m.index, end);
      else if (/^[A-Z]/.test(word)) push("type", m.index, end);
      else push(/^\s*\(/.test(line.slice(end)) ? "call" : "plain", m.index, end);
    } else push("punct", m.index, end);
  }
}

/** Every line's runs, kept between edits: only lines that changed are read again. */
export function createHighlighter(): (lines: readonly string[]) => readonly Token[][] {
  let before: { text: string; from: LineState; to: LineState; tokens: Token[] }[] = [];
  return (lines) => {
    // Lines added or taken away move the ones after them: match those from the end.
    const shift = before.length - lines.length;
    let state: LineState = "code";
    const next = lines.map((text, i) => {
      const from: LineState = state;
      const old = [before[i], before[i + shift]].find((l) => l && l.text === text && l.from === from);
      const line = old ?? { text, from, ...(({ tokens, state: to }) => ({ tokens, to }))(tokenizeLine(text, from)) };
      state = line.to;
      return line;
    });
    before = next;
    return next.map((l) => l.tokens);
  };
}
