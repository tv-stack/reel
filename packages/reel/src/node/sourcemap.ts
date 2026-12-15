// Maps places in the page's bundle (app.js:line:column, from a stack trace) back to the
// composition's source files, with the bundle's source map. Used to give errors and `reel check`
// problems a file and line.

export interface SourceMapJson {
  sources: string[];
  mappings: string;
}

/** A place in a source file (1-based line and column). */
export interface SourcePlace {
  file: string;
  line: number;
  column: number;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const digit = new Map([...B64].map((c, i) => [c, i]));

/** Decoded segments per generated line: [generated column, source, line, column] (0-based). */
type Line = [number, number, number, number][];

export class SourceMap {
  private lines: Line[] = [];
  readonly sources: string[];

  constructor(map: SourceMapJson) {
    this.sources = map.sources;
    let src = 0;
    let line = 0;
    let col = 0;
    for (const text of map.mappings.split(";")) {
      const segs: Line = [];
      let gen = 0;
      for (const seg of text.split(",")) {
        if (!seg) continue;
        const v = vlq(seg);
        gen += v[0]!;
        if (v.length < 4) continue;
        src += v[1]!;
        line += v[2]!;
        col += v[3]!;
        segs.push([gen, src, line, col]);
      }
      this.lines.push(segs);
    }
  }

  /** The source place of generated `line` and `column` (1-based), or null when unmapped. */
  find(line: number, column: number): SourcePlace | null {
    const segs = this.lines[line - 1];
    if (!segs?.length) return null;
    let best = segs[0]!;
    for (const s of segs) {
      if (s[0] <= column - 1) best = s;
      else break;
    }
    const file = this.sources[best[1]];
    return file ? { file, line: best[2] + 1, column: best[3] + 1 } : null;
  }

  /**
   * The first frame of a V8 stack trace that maps to a file `keep` accepts (by default any file
   * outside reel, the renderer and node_modules): where the composition's own code is.
   */
  locate(stack: string | undefined, keep: (file: string) => boolean = isUserFile): SourcePlace | null {
    return this.trace(stack, keep)[0] ?? null;
  }

  /** Every frame of a stack trace that maps to a file `keep` accepts, innermost first. */
  trace(stack: string | undefined, keep: (file: string) => boolean = isUserFile): SourcePlace[] {
    if (stack?.startsWith("loc:")) {
      const place = parseLoc(stack);
      return place && keep(place.file) ? [place] : [];
    }
    const out: SourcePlace[] = [];
    for (const m of (stack ?? "").matchAll(/app\.js:(\d+):(\d+)/g)) {
      const place = this.find(Number(m[1]), Number(m[2]));
      if (place && keep(place.file)) out.push(place);
    }
    return out;
  }
}

/** Parses a studio `loc:<file>:<line>:<column>` marker into a 1-based SourcePlace. */
export function parseLoc(at: string | undefined): SourcePlace | null {
  if (!at?.startsWith("loc:")) return null;
  const m = /^loc:(.+):(\d+):(\d+)$/.exec(at);
  return m ? { file: m[1]!, line: Number(m[2]), column: Number(m[3]) } : null;
}

/** Builds an array of UTF-16 character offsets where each 1-based line begins. */
export function computeLineStarts(src: string): number[] {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** Converts a UTF-16 character offset into a 1-based `{ line, column }` using `lineStarts`. */
export function lineColOf(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - lineStarts[lo]! + 1 };
}

/** A file of the composition, not of reel, the renderer or a package. */
export function isUserFile(file: string): boolean {
  return !/[\\/](node_modules|\.stack|\.reel)[\\/]/.test(file) && !/[\\/]packages[\\/]reel[\\/]src[\\/]/.test(file);
}

function vlq(text: string): number[] {
  const out: number[] = [];
  let value = 0;
  let shift = 0;
  for (const c of text) {
    const d = digit.get(c) ?? 0;
    value += (d & 31) << shift;
    if (d & 32) shift += 5;
    else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return out;
}
