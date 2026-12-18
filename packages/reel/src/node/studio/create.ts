// Creates a new composition folder and `scene.ts` (or `scene.tsx`) inside the Studio root, from a
// starter template (`blank`, `title`, `motion`) or pasted/imported `@js-stack/reel` source code.
// Validates project names against traversal/collisions, checks video dimensions and hex colors, and
// validates imported code with OXC before the server compiles it with rolldown.
import { existsSync } from "node:fs";
import { extname, isAbsolute, join, resolve, sep } from "node:path";
import { parseSync } from "rolldown/utils";
import { jsxFlavor } from "../jsx.ts";
import { computeLineStarts, lineColOf } from "../sourcemap.ts";
import { assertInsideRoot, StudioError } from "./patch.ts";

export type ProjectTemplate = "blank" | "title" | "motion" | "code";

export interface CreateProjectRequest {
  /** Folder name (or safe relative subfolder path, e.g. `my-intro` or `campaigns/launch`). */
  name: string;
  width?: number;
  height?: number;
  fps?: number;
  durationInFrames?: number;
  durationSeconds?: number;
  background?: string;
  template?: ProjectTemplate;
  /** Source code when `template === "code"` (pasted or loaded from a `.ts`/`.tsx` file). */
  code?: string;
  /** Original filename when importing a file (helps choose `.ts` vs `.tsx`). */
  fileName?: string;
  /**
   * With `code`: the project's other text files (its JSON data, its other modules), by path inside
   * the project folder, written before the first build (a project pulled from a repository).
   */
  files?: Record<string, string>;
}

export interface PreparedProject {
  /** Absolute directory where the project will live. */
  dir: string;
  /** Relative folder path from the studio root (forward slashes). */
  relDir: string;
  /** Entry filename (`scene.ts` or `scene.tsx`). */
  entryName: "scene.ts" | "scene.tsx";
  /** Absolute path to the entry file. */
  entry: string;
  /** Source text to write into `entry`. */
  code: string;
  template: ProjectTemplate;
  /** The other text files, by absolute path. */
  files: { path: string; text: string }[];
}

const VALID_TEMPLATES = new Set<ProjectTemplate>(["blank", "title", "motion", "code"]);
const RESERVED_SEGMENTS = new Set(["node_modules", "out", ".reel", ".git", "public", "dist", ".stack"]);
const SEGMENT_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const MAX_NAME_LENGTH = 120;
const MAX_DEPTH = 3;
const MAX_CODE_BYTES = 512 * 1024;
const MIN_DIM = 64;
const MAX_WIDTH = 7680;
const MAX_HEIGHT = 4320;
const MIN_FPS = 1;
const MAX_FPS = 120;
const MAX_FRAMES = 36000;
const MAX_FILES = 200;
const MAX_FILES_BYTES = 2 * 1024 * 1024;
const TEXT_FILE_RE = /\.(?:[cm]?[jt]sx?|json|md|txt|css|html|ya?ml)$/i;

/** A project's extra text files, checked: relative paths inside the folder, text kinds, a size limit. */
export function prepareFiles(dir: string, entryName: string, raw: unknown): { path: string; text: string }[] {
  if (raw === undefined || raw === null) return [];
  if (typeof raw !== "object" || Array.isArray(raw)) throw new StudioError("path-invalid", "files must be an object of path to text", 400);
  const out: { path: string; text: string }[] = [];
  let bytes = 0;
  for (const [rel, text] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof text !== "string") throw new StudioError("path-invalid", `file ${JSON.stringify(rel)} must be text`, 400);
    const segments = rel.replace(/^\.\//, "").split("/");
    if (!rel || rel.startsWith("/") || rel.includes("\\") || rel.includes("\0") || segments.some((s) => !s || s === "." || s === ".." || s.startsWith(".") || RESERVED_SEGMENTS.has(s.toLowerCase()))) {
      throw new StudioError("path-invalid", `invalid file path: ${JSON.stringify(rel)}`, 400);
    }
    if (!TEXT_FILE_RE.test(rel)) throw new StudioError("path-invalid", `not a code or data file: ${JSON.stringify(rel)}`, 400);
    if (segments.join("/") === entryName) continue;
    if (/\.json$/i.test(rel)) {
      try {
        JSON.parse(text);
      } catch (err) {
        throw new StudioError("syntax-error", `invalid JSON in ${rel}: ${(err as Error).message}`, 400);
      }
    }
    bytes += new TextEncoder().encode(text).length;
    if (out.length >= MAX_FILES || bytes > MAX_FILES_BYTES) throw new StudioError("path-invalid", `too many or too large files (at most ${MAX_FILES}, ${MAX_FILES_BYTES} bytes)`, 413);
    out.push({ path: join(dir, ...segments), text });
  }
  return out;
}

/** Validates a project name / relative folder path strictly inside `root` without touching disk. */
export function validateProjectName(root: string, rawName: unknown): { dir: string; relDir: string; segments: string[] } {
  if (typeof rawName !== "string") {
    throw new StudioError("path-invalid", "project name is required", 400);
  }
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new StudioError("path-invalid", "project name is required", 400);
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new StudioError("path-invalid", `project name must be at most ${MAX_NAME_LENGTH} characters`, 400);
  }
  if (trimmed.includes("\\") || trimmed.startsWith("/") || isAbsolute(trimmed) || /^[a-zA-Z]:/.test(trimmed)) {
    throw new StudioError("path-invalid", `invalid project path: ${JSON.stringify(rawName)}`, 403);
  }
  const segments = trimmed.split("/");
  if (segments.includes("..")) {
    throw new StudioError("path-invalid", `path traversal is not allowed: ${JSON.stringify(rawName)}`, 403);
  }
  if (segments.length > MAX_DEPTH) {
    throw new StudioError("path-invalid", `project path is too deeply nested (max ${MAX_DEPTH} folders)`, 400);
  }
  for (const seg of segments) {
    if (!seg || seg === "." || seg.startsWith(".")) {
      throw new StudioError("path-invalid", `invalid folder segment in project name: ${JSON.stringify(rawName)}`, 400);
    }
    if (RESERVED_SEGMENTS.has(seg.toLowerCase())) {
      throw new StudioError("path-invalid", `folder name ${JSON.stringify(seg)} is reserved`, 400);
    }
    if (!SEGMENT_RE.test(seg)) {
      throw new StudioError(
        "path-invalid",
        "project name may only contain letters, numbers, hyphens, underscores, and / for subfolders",
        400,
      );
    }
  }
  const absRoot = resolve(root);
  const dir = resolve(absRoot, ...segments);
  if (!dir.startsWith(absRoot + sep)) {
    throw new StudioError("path-invalid", `project path escapes studio root: ${JSON.stringify(rawName)}`, 403);
  }
  assertInsideRoot(absRoot, dir, rawName);
  if (existsSync(dir)) {
    throw new StudioError("project-exists", `folder already exists: ${segments.join("/")}`, 409);
  }
  return { dir, relDir: segments.join("/"), segments };
}

/**
 * The code of a composition pasted as it came: a whole file, or an answer from an AI chat with the
 * code in a Markdown fence (```ts ... ```) among other text. With fences, the one that holds a
 * `define...Composition(` call is taken (the longest such, else the longest fence).
 */
export function stripCodeFence(raw: string): string {
  const fences = [...raw.matchAll(/^[ \t]*(`{3,}|~{3,})[^\n`]*\r?\n([\s\S]*?)\r?\n[ \t]*\1[ \t]*$/gm)].map((m) => m[2]!);
  const define = /\bdefine(?:Solid|React)?Composition\s*\(/;
  const pick = (list: string[]) => list.reduce<string | null>((best, f) => (best === null || f.length > best.length ? f : best), null);
  const withDefine = fences.filter((f) => define.test(f));
  let body = raw;
  if (withDefine.length) body = pick(withDefine)!;
  else if (fences.length && !define.test(raw)) body = pick(fences)!;
  return body.endsWith("\n") ? body : `${body}\n`;
}

/** Expands 3/4-digit hex to 6-digit `#rrggbb` and computes WCAG relative luminance (0..1). */
function hexLuminance(hex: string): number {
  const h = hex.slice(1);
  let r: number;
  let g: number;
  let b: number;
  if (h.length === 3 || h.length === 4) {
    r = parseInt(h[0]! + h[0]!, 16) / 255;
    g = parseInt(h[1]! + h[1]!, 16) / 255;
    b = parseInt(h[2]! + h[2]!, 16) / 255;
  } else {
    r = parseInt(h.slice(0, 2), 16) / 255;
    g = parseInt(h.slice(2, 4), 16) / 255;
    b = parseInt(h.slice(4, 6), 16) / 255;
  }
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function normalizeBackground(raw: unknown): string {
  if (raw === undefined || raw === null || raw === "") return "#101014";
  if (typeof raw !== "string") {
    throw new StudioError("composition-invalid", "background must be a hex color string (e.g. #101014)", 400);
  }
  const trimmed = raw.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    throw new StudioError("composition-invalid", `invalid background color: ${JSON.stringify(raw)} (use #rrggbb)`, 400);
  }
  return trimmed;
}

function parseIntInRange(value: unknown, fallback: number, name: string, min: number, max: number, even = false): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new StudioError("composition-invalid", `${name} must be an integer`, 400);
  }
  if (value < min || value > max) {
    throw new StudioError("composition-invalid", `${name} must be between ${min} and ${max} (got ${value})`, 400);
  }
  if (even && value % 2 !== 0) {
    throw new StudioError("composition-invalid", `${name} must be an even integer (got ${value})`, 400);
  }
  return value;
}

function resolveDuration(durationInFrames: unknown, durationSeconds: unknown, fps: number): number {
  if (durationInFrames !== undefined && durationInFrames !== null) {
    return parseIntInRange(durationInFrames, Math.round(5 * fps), "durationInFrames", 1, MAX_FRAMES);
  }
  if (durationSeconds !== undefined && durationSeconds !== null) {
    if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      throw new StudioError("composition-invalid", "durationSeconds must be a positive number", 400);
    }
    const frames = Math.round(durationSeconds * fps);
    if (frames < 1 || frames > MAX_FRAMES) {
      throw new StudioError("composition-invalid", `duration must be between 1 and ${MAX_FRAMES} frames`, 400);
    }
    return frames;
  }
  return Math.round(5 * fps);
}

/** Human-readable display title derived from the folder's last segment (`my-intro` -> `My Intro`). */
function titleFromName(segment: string): string {
  const words = segment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(" ") || "New Video";
}

/** Generates clean, editable `@js-stack/reel` composition source for a starter template. */
export function generateProjectCode(opts: {
  template: Exclude<ProjectTemplate, "code">;
  title: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  background: string;
}): string {
  const { template, title, width, height, fps, durationInFrames, background } = opts;
  const dark = hexLuminance(background) < 0.35;
  const fg = dark ? "#ffffff" : "#111111";
  const muted = dark ? "#b8bcc4" : "#4b5563";
  const accent = dark ? "#5fa1f3" : "#006bff";

  if (template === "blank") {
    return `import { defineComposition } from "@js-stack/reel";

export default defineComposition({
  width: ${width},
  height: ${height},
  fps: ${fps},
  durationInFrames: ${durationInFrames},
  background: ${JSON.stringify(background)},
  setup(stage) {
    // Add layers here or use the + button in Reel Studio.
    void stage;
    return () => {};
  },
});
`;
  }

  // Proportional sizing inside the 90% title-safe area, meeting reel check's min font size on any aspect ratio.
  const padX = Math.round(width * 0.1);
  const contentW = width - 2 * padX;
  const minDim = Math.min(width, height);
  const scale1080 = height / 1080;
  const titleSize = Math.max(Math.ceil(48 * scale1080), Math.round(minDim * 0.075));
  const titleLine = Math.round(titleSize * 1.15);
  const subSize = Math.max(Math.ceil(30 * scale1080), Math.round(minDim * 0.036));
  const subLine = Math.round(subSize * 1.3);
  const barW = Math.round(Math.min(contentW * 0.22, minDim * 0.16));
  const barH = Math.max(4, Math.round(minDim * 0.008));
  const gap = Math.round(minDim * 0.028);
  const blockH = barH + gap + titleLine + gap + subLine;
  const startY = Math.round((height - blockH) / 2);
  const titleY = startY + barH + gap;
  const subY = titleY + titleLine + gap;

  if (template === "title") {
    return `import { defineComposition } from "@js-stack/reel";

export default defineComposition({
  width: ${width},
  height: ${height},
  fps: ${fps},
  durationInFrames: ${durationInFrames},
  background: ${JSON.stringify(background)},
  setup(stage) {
    stage.node({
      name: "accent",
      x: ${padX},
      y: ${startY},
      w: ${barW},
      h: ${barH},
      color: ${JSON.stringify(accent)},
    });
    stage.node({
      name: "title",
      x: ${padX},
      y: ${titleY},
      w: ${contentW},
      text: ${JSON.stringify(title)},
      fontSize: ${titleSize},
      lineHeight: ${titleLine},
      fontFamily: "sans-serif",
      fontWeight: "700",
      wrap: true,
      maxLines: 2,
      color: ${JSON.stringify(fg)},
    });
    stage.node({
      name: "subtitle",
      x: ${padX},
      y: ${subY},
      w: ${contentW},
      text: "Edit text, layout, and timing in Reel Studio",
      fontSize: ${subSize},
      lineHeight: ${subLine},
      fontFamily: "sans-serif",
      wrap: true,
      maxLines: 2,
      color: ${JSON.stringify(muted)},
    });
    return () => {};
  },
});
`;
  }

  // `motion`: animated entrance using `spring` + `interpolate`, with editable literal layout props.
  const introEnd = Math.max(1, Math.min(Math.round(fps * 0.4), Math.max(1, Math.floor(durationInFrames / 3))));
  const subFrom = Math.min(Math.round(fps * 0.15), Math.max(0, durationInFrames - 2));
  const subEnd = Math.min(subFrom + introEnd, Math.max(subFrom + 1, durationInFrames - 1));
  return `import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: ${width},
  height: ${height},
  fps: ${fps},
  durationInFrames: ${durationInFrames},
  background: ${JSON.stringify(background)},
  setup(stage) {
    const accent = stage.node({
      name: "accent",
      x: ${padX},
      y: ${startY},
      w: ${barW},
      h: ${barH},
      color: ${JSON.stringify(accent)},
    });
    const title = stage.node({
      name: "title",
      x: ${padX},
      y: ${titleY},
      w: ${contentW},
      text: ${JSON.stringify(title)},
      fontSize: ${titleSize},
      lineHeight: ${titleLine},
      fontFamily: "sans-serif",
      fontWeight: "700",
      wrap: true,
      maxLines: 2,
      color: ${JSON.stringify(fg)},
    });
    const subtitle = stage.node({
      name: "subtitle",
      x: ${padX},
      y: ${subY},
      w: ${contentW},
      text: "Built with @js-stack/reel",
      fontSize: ${subSize},
      lineHeight: ${subLine},
      fontFamily: "sans-serif",
      wrap: true,
      maxLines: 2,
      color: ${JSON.stringify(muted)},
    });
    return (frame) => {
      const pop = spring({ frame, fps: ${fps}, config: { damping: 16, stiffness: 120 } });
      accent.w = Math.max(12, Math.round(interpolate(pop, [0, 1], [12, ${barW}])));
      title.alpha = interpolate(frame, [0, ${introEnd}], [0.2, 1], { easing: Easing.out(Easing.cubic) });
      subtitle.alpha = interpolate(frame, [${subFrom}, ${subEnd}], [0, 1], { easing: Easing.out(Easing.cubic) });
    };
  },
});
`;
}

type AstNode = Record<string, unknown>;

/** Reads a numeric literal property (e.g. `width: 1920`) from a `defineComposition({ ... })` call, if literal. */
function literalNumberProp(obj: AstNode, key: string): number | undefined {
  const props = obj.properties as AstNode[] | undefined;
  if (!Array.isArray(props)) return undefined;
  for (const p of props) {
    if (p.type !== "Property") continue;
    const k = p.key as AstNode | undefined;
    const name = k?.type === "Identifier" ? k.name : k?.type === "Literal" ? k.value : undefined;
    if (name !== key) continue;
    const v = p.value as AstNode | undefined;
    if (v?.type === "Literal" && typeof v.value === "number") return v.value;
    if (v?.type === "UnaryExpression" && v.operator === "-") {
      const arg = v.argument as AstNode | undefined;
      if (arg?.type === "Literal" && typeof arg.value === "number") return -arg.value;
    }
  }
  return undefined;
}

/**
 * Validates pasted/imported composition code statically:
 * 1. Strips accidental outer Markdown code fences.
 * 2. Chooses `.tsx` when JSX/Solid/React is used, else `.ts`.
 * 3. Parses with OXC and reports exact line/column on syntax errors.
 * 4. Verifies `export default` + `define(Solid|React)?Composition(...)` and basic literal config sanity.
 */
export function validateImportedCode(rawCode: unknown, fileName?: string): { code: string; entryName: "scene.ts" | "scene.tsx" } {
  if (typeof rawCode !== "string" || !rawCode.trim()) {
    throw new StudioError("composition-invalid", "paste or load composition code first", 400);
  }
  if (new TextEncoder().encode(rawCode).length > MAX_CODE_BYTES) {
    throw new StudioError("payload-too-large", `code exceeds maximum size (${MAX_CODE_BYTES} bytes)`, 413);
  }
  const code = stripCodeFence(rawCode);
  const ext = fileName ? extname(fileName.trim()).toLowerCase() : "";
  const isTsx =
    ext === ".tsx" ||
    ext === ".jsx" ||
    jsxFlavor(code) !== null ||
    /\bdefine(?:Solid|React)Composition\s*\(/.test(code);
  const entryName: "scene.ts" | "scene.tsx" = isTsx ? "scene.tsx" : "scene.ts";

  const parsed = parseSync(entryName, code, { lang: isTsx ? "tsx" : "ts" });
  if (parsed.errors.length > 0) {
    const first = parsed.errors[0]!;
    const offset = first.labels?.[0]?.start;
    const loc = typeof offset === "number" ? lineColOf(computeLineStarts(code), offset) : undefined;
    throw new StudioError("syntax-error", first.message, 400, loc ? { line: loc.line, column: loc.column } : undefined);
  }

  // Must match `findCompositions` discovery rules so restarting `reel studio` still discovers it.
  if (!/\bexport\s+default\b/.test(code) || !/\bdefine(?:Solid|React)?Composition\s*\(/.test(code)) {
    throw new StudioError(
      "composition-invalid",
      "code must have `export default defineComposition(...)` (or defineSolidComposition / defineReactComposition)",
      400,
    );
  }

  // Inspect the AST's default export for obvious invalid literal config (e.g. odd width/height or <= 0).
  const body = (parsed.program as unknown as AstNode | undefined)?.body as AstNode[] | undefined;
  const defExport = body?.find((s) => s.type === "ExportDefaultDeclaration");
  if (!defExport) {
    throw new StudioError("composition-invalid", "code must have a default export", 400);
  }
  const decl = defExport.declaration as AstNode | undefined;
  const call = decl?.type === "CallExpression" ? decl : undefined;
  const arg0 = (call?.arguments as AstNode[] | undefined)?.[0];
  if (arg0?.type === "ObjectExpression") {
    const w = literalNumberProp(arg0, "width");
    const h = literalNumberProp(arg0, "height");
    const fps = literalNumberProp(arg0, "fps");
    const dur = literalNumberProp(arg0, "durationInFrames");
    if (w !== undefined && (!Number.isInteger(w) || w <= 0 || w % 2 !== 0)) {
      throw new StudioError("composition-invalid", `width must be an even positive integer (got ${w})`, 400);
    }
    if (h !== undefined && (!Number.isInteger(h) || h <= 0 || h % 2 !== 0)) {
      throw new StudioError("composition-invalid", `height must be an even positive integer (got ${h})`, 400);
    }
    if (fps !== undefined && !(fps > 0)) {
      throw new StudioError("composition-invalid", `fps must be greater than 0 (got ${fps})`, 400);
    }
    if (dur !== undefined && (!Number.isInteger(dur) || dur <= 0)) {
      throw new StudioError("composition-invalid", `durationInFrames must be a positive integer (got ${dur})`, 400);
    }
  }

  return { code, entryName };
}

/** Validates a create-project request and prepares the folder path, entry path, and source code. */
export function prepareProject(root: string, request: CreateProjectRequest): PreparedProject {
  const { dir, relDir, segments } = validateProjectName(root, request.name);
  const template: ProjectTemplate = request.template ?? (typeof request.code === "string" && request.code.trim() ? "code" : "title");
  if (!VALID_TEMPLATES.has(template)) {
    throw new StudioError("composition-invalid", `unknown template: ${JSON.stringify(template)}`, 400);
  }
  if (template === "code") {
    const { code, entryName } = validateImportedCode(request.code, request.fileName);
    return { dir, relDir, entryName, entry: join(dir, entryName), code, template, files: prepareFiles(dir, entryName, request.files) };
  }
  const width = parseIntInRange(request.width, 1920, "width", MIN_DIM, MAX_WIDTH, true);
  const height = parseIntInRange(request.height, 1080, "height", MIN_DIM, MAX_HEIGHT, true);
  const fps = parseIntInRange(request.fps, 30, "fps", MIN_FPS, MAX_FPS);
  const durationInFrames = resolveDuration(request.durationInFrames, request.durationSeconds, fps);
  const background = normalizeBackground(request.background);
  const title = titleFromName(segments[segments.length - 1]!);
  const code = generateProjectCode({ template, title, width, height, fps, durationInFrames, background });
  return { dir, relDir, entryName: "scene.ts", entry: join(dir, "scene.ts"), code, template, files: [] };
}
