// `reel check`: static checks of the composition's source files, then the rendered checks in the
// page (browser/check.ts) on sampled frames. Problems come back in one shape, each with a stable
// code, a severity, the frames it was seen at, the element (its path, and the source line where
// it was made) and a suggestion. The codes are documented in the package README.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckOptions, PageProblem, Severity } from "../browser/check.ts";
import { ReelError, errorJson, rel } from "./errors.js";
import { renderSheet, type SheetOptions } from "./render.ts";
import { stopwatch, type Project, type Timings } from "./session.ts";
import { sheetFrames } from "../shared/frames.ts";
import { isUserFile } from "./sourcemap.ts";

export interface CheckRunOptions {
  /** Frames `from` to `to - 1` (default all). */
  from?: number;
  to?: number;
  /** Check every `step`-th frame (default: 6 frames a second). The last frame is always checked. */
  step?: number;
  titleSafe?: number;
  minFontSize?: number;
  minContrast?: number;
  minContrastLarge?: number;
  /**
   * Also writes a contact sheet of the checked range (`reel check --sheet`), from the same page:
   * 12 frames spread over it (or `count`, `every`, `frames`), plus the first frame of each error
   * and warning, so one call shows the problems and the timeline.
   */
  sheet?: SheetOptions;
}

export interface Problem {
  code: string;
  severity: Severity;
  message: string;
  suggestion: string;
  /** First and last frame it was seen at (null: not tied to frames). */
  frames: [number, number] | null;
  /** Runs of checked frames it was seen in. */
  ranges: [number, number][];
  element?: { id: number; path: string; name?: string; text?: string };
  /** The other element of a problem between two (`text-covered`: the text), with its source line. */
  other?: { id: number; path: string; name?: string; text?: string; file?: string; line?: number };
  /** Where in the source: the line that made the element, or the line of the static problem. */
  file?: string;
  line?: number;
  column?: number;
  /** When the element was made in a helper function: the places that called it (outermost last). */
  calledFrom?: string[];
}

export interface CheckReport {
  ok: boolean;
  entry: string;
  frames: { from: number; to: number; step: number; checked: number };
  summary: { errors: number; warnings: number; info: number };
  problems: Problem[];
  /** The sheet `--sheet` wrote: its file and frames (null: the composition did not start). */
  sheet?: { output: string; frames: number[]; problemFrames: number[] } | null;
  timings: Timings;
}

/** Codes a failed start of the page turns into one problem (the composition's fault, not the machine's). */
const STARTUP = new Set(["bundle-failed", "setup-failed", "pose-failed", "composition-invalid", "asset-failed", "text-overflow"]);

export async function runCheck(
  project: Project | (() => Promise<Project>),
  entry: string,
  publicDir: string | null,
  o: CheckRunOptions,
  timings: Timings = {},
): Promise<CheckReport> {
  const lap = stopwatch(timings);
  const problems: Problem[] = [];
  let frames = { from: 0, to: 0, step: 0, checked: 0 };
  let opened: Project | null = null;
  try {
    opened = typeof project === "function" ? await project() : project;
    const [tab] = await opened.tabs(1);
    lap("page ready");
    const { durationInFrames, fps } = tab!.config;
    const from = Math.max(0, Math.min(o.from ?? 0, durationInFrames - 1));
    const to = Math.max(from + 1, Math.min(o.to ?? durationInFrames, durationInFrames));
    const step = Math.max(1, Math.round(o.step ?? fps / 6));
    const list: number[] = [];
    for (let f = from; f < to; f += step) list.push(f);
    if (list[list.length - 1] !== to - 1) list.push(to - 1);
    frames = { from, to, step, checked: list.length };
    const options: CheckOptions = {
      frames: list,
      titleSafe: o.titleSafe ?? 0.9,
      minFontSize: o.minFontSize ?? 24,
      minContrast: o.minContrast ?? 4.5,
      minContrastLarge: o.minContrastLarge ?? 3,
    };
    const r = await opened.call<{ problems: PageProblem[] }>(tab!, `check(${JSON.stringify(options)})`);
    lap("rendered checks");
    for (const p of r.problems) problems.push(toProblem(p, list, opened));
  } catch (e) {
    const err = e instanceof ReelError ? e : null;
    if (!err || !STARTUP.has(err.code)) throw e;
    const j = errorJson(err);
    problems.push({
      code: j.code,
      severity: "error",
      message: j.message,
      suggestion: j.hint,
      frames: null,
      ranges: [],
      ...(j.file ? { file: j.file, line: j.line, column: j.column } : {}),
    });
  }
  // Static checks read the files the bundle read (when it was made).
  const files = opened?.files ?? [];
  // A missing file found in the source and also failed in the page is listed once, at its source line.
  for (const s of staticChecks(files.length ? files : [entry], publicDir)) {
    const twin = problems.findIndex((p) => p.code === "asset-failed" && p.message.includes(JSON.stringify(s.message.split(" ")[0])));
    if (s.code === "asset-missing" && twin >= 0) problems.splice(twin, 1);
    problems.push(s);
  }
  lap("static checks");

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  problems.sort((a, b) => order[a.severity] - order[b.severity] || (a.frames?.[0] ?? -1) - (b.frames?.[0] ?? -1));
  const count = (s: Severity) => problems.filter((p) => p.severity === s).length;
  const summary = { errors: count("error"), warnings: count("warning"), info: count("info") };
  let sheet: CheckReport["sheet"];
  if (o.sheet) {
    sheet = null;
    if (opened && frames.checked) {
      // The first frame of each error and warning joins the sheet, so its tile shows the problem.
      const problemFrames = [...new Set(problems.filter((p) => p.severity !== "info" && p.frames).map((p) => p.frames![0]))];
      const base = o.sheet.frames?.length ? o.sheet.frames : sheetFrames(frames.from, frames.to, o.sheet);
      const list = [...new Set([...base, ...problemFrames])].toSorted((a, b) => a - b);
      const sheetTimings: Timings = {};
      const s = await renderSheet(opened, { ...o.sheet, frames: list, lenient: true }, sheetTimings);
      timings.sheet = Object.values(sheetTimings).reduce((a, b) => a + b, 0);
      sheet = { output: s.output, frames: s.frames, problemFrames: problemFrames.filter((f) => !base.includes(f)) };
    }
  }
  return { ok: summary.errors === 0, entry, frames, summary, problems, ...(o.sheet ? { sheet } : {}), timings };
}

function toProblem(p: PageProblem, sampled: number[], project: Project): Problem {
  const index = new Map(sampled.map((f, i) => [f, i]));
  const ranges: [number, number][] = [];
  for (const f of p.frames) {
    const last = ranges[ranges.length - 1];
    if (last && index.get(f) === index.get(last[1])! + 1) last[1] = f;
    else ranges.push([f, f]);
  }
  const trace = project.map?.trace(p.element?.at ?? p.at) ?? [];
  const place = trace[0];
  const out: Problem = {
    code: p.code,
    severity: p.severity,
    message: p.message,
    suggestion: p.suggestion,
    frames: ranges.length ? [ranges[0]![0], ranges[ranges.length - 1]![1]] : null,
    ranges,
  };
  if (p.element) {
    const { at: _at, ...element } = p.element;
    out.element = element;
  }
  if (place) Object.assign(out, { file: rel(place.file), line: place.line, column: place.column });
  if (p.other) {
    const { at, ...other } = p.other;
    const where = project.map?.trace(at)[0];
    out.other = where ? { ...other, file: rel(where.file), line: where.line } : other;
  }
  // A node made in a helper: the lines that called it, so the right call can be found.
  const callers = trace.slice(1, 3).map((t) => `${rel(t.file)}:${t.line}`);
  if (callers.length) out.calledFrom = callers;
  return out;
}

const MEDIA = /(["'`])(\/[^"'`\s$]+\.(?:png|jpe?g|webp|gif|avif|svg|woff2?|ttf|otf|mp3|m4a|aac|wav|ogg|opus|flac))\1/gi;
const CLOCKS: [RegExp, string][] = [
  [/\bMath\.random\s*\(/, "Math.random()"],
  [/\bDate\.now\s*\(/, "Date.now()"],
  [/\bnew Date\s*\(\s*\)/, "new Date()"],
  [/\bperformance\.now\s*\(/, "performance.now()"],
];

/**
 * Checks of the source: clocks and `Math.random()` (a frame must depend on its number only), and
 * asset paths (`"/name.jpg"`) with no file in the public folder.
 */
export function staticChecks(files: string[], publicDir: string | null): Problem[] {
  const out: Problem[] = [];
  for (const file of files) {
    if (!isUserFile(file) || !/\.(?:[cm]?[jt]sx?|json)$/.test(file) || !existsSync(file)) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((text, i) => {
      const code = text.replace(/\/\/.*$/, "");
      if (/^\s*\*/.test(code)) return;
      for (const [re, name] of CLOCKS) {
        if (!re.test(code)) continue;
        out.push({
          code: "nondeterministic",
          severity: "error",
          message: `${name} makes a frame depend on more than its number: stills, ranges and parallel encoders will not match`,
          suggestion: name === "Math.random()" ? "Use random(seed) or createRandom(seed) from @js-stack/reel." : "Compute everything from `frame` (and fps): no clocks.",
          frames: null,
          ranges: [],
          file: rel(file),
          line: i + 1,
          column: code.search(re) + 1,
        });
      }
      for (const m of code.matchAll(MEDIA)) {
        const path = m[2]!;
        if (publicDir && existsSync(join(publicDir, decodeURI(path)))) continue;
        out.push({
          code: "asset-missing",
          severity: "error",
          message: publicDir
            ? `${path} is not in the public folder (${rel(publicDir)})`
            : `${path} is used but there is no public folder (public/ next to the entry, or --public)`,
          suggestion: `Put the file at public${path} next to the composition, or fix the path.`,
          frames: null,
          ranges: [],
          file: rel(file),
          line: i + 1,
          column: (m.index ?? 0) + 2,
        });
      }
    });
  }
  return out;
}
