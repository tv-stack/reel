// Safe targeted TypeScript/TSX/JSON AST source patcher for Reel Studio.
// Parses with rolldown's OXC parser (`rolldown/utils`) and applies exact character-offset edits so
// comments, formatting, imports, and custom animation code remain untouched.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseSync } from "rolldown/utils";
import { computeLineStarts, lineColOf } from "../sourcemap.ts";

/** Classification of a node property binding discovered in source code. */
export type PropBindingKind = "literal" | "data" | "expression";

/** Metadata about one property of a node or sequence in source code. */
export interface PropBinding {
  name: string;
  kind: PropBindingKind;
  /** Literal value (when `literal`), or current value resolved from JSON (when `data`). */
  value?: unknown;
  /** Raw source text of the property value expression. */
  raw: string;
  /** For `data`: absolute path to the imported JSON file, path inside it, and current JSON etag. */
  dataFile?: string;
  dataPath?: (string | number)[];
  dataEtag?: string;
  /** True when `setProp` can safely edit this property without destroying dynamic code. */
  editable: boolean;
  /** 1-based line and column of the property in the source file. */
  line: number;
  column: number;
}

/** Source-level inspection result for a node or sequence at `file:line:column`. */
export interface NodeSourceInfo {
  file: string;
  line: number;
  column: number;
  syntax: "stage-call" | "stage-sequence" | "jsx" | "jsx-sequence";
  variableName?: string;
  tagName?: string;
  span: { start: number; end: number };
  /** The 1-based line the node's call or element ends on. */
  endLine: number;
  props: Record<string, PropBinding>;
  etag: string;
}

/** Target source location (1-based line and column). */
export interface SourceTarget {
  file: string;
  line: number;
  column: number;
}

/** Supported structured edit operations on composition source and data files. */
export type PatchOperation =
  | {
      op: "setProp";
      target: SourceTarget;
      prop: string;
      value: unknown;
      /** For `data` bindings: `"data"` (default) edits the JSON file; `"inline"` replaces in source. */
      dataMode?: "data" | "inline";
    }
  | {
      /** Several props of one node in one write (a drag moves `x` and `y`). All must be in one file. */
      op: "setProps";
      target: SourceTarget;
      props: Record<string, unknown>;
    }
  | {
      op: "setSequenceTiming";
      target: SourceTarget;
      from?: number;
      durationInFrames?: number;
    }
  | {
      op: "setConfig";
      file: string;
      config: Partial<{
        width: number;
        height: number;
        fps: number;
        durationInFrames: number;
        background: string | number;
        content: "default" | "detail";
      }>;
    }
  | {
      op: "addNode";
      file: string;
      anchor?: SourceTarget;
      position?: "before" | "after" | "inside";
      kind: "view" | "text" | "sequence";
      props?: Record<string, unknown>;
      name?: string;
    }
  | {
      op: "deleteNode";
      target: SourceTarget;
    }
  | {
      /** Sets props of one track of the composition's `audio` list; `null` removes a prop. */
      op: "setAudio";
      file: string;
      index: number;
      props: Record<string, unknown>;
    }
  | { op: "addAudio"; file: string; props: Record<string, unknown> }
  | { op: "deleteAudio"; file: string; index: number }
  | {
      /**
       * Sets default values in the composition's `props` object (its input props), one key at a
       * time so the rest of the object keeps its formatting; adds `props` when it has none.
       */
      op: "setDefaultProps";
      file: string;
      props: Record<string, string | number | boolean>;
    }
  | {
      /**
       * Inserts statements into `setup` before its final `return` (a block of the studio's preset
       * library). `$stage` in `code` is written as setup's own stage parameter. Each named import
       * in `imports` is added to the file when missing (into an import of the same module, else
       * a new import line after the last one).
       */
      op: "insertCode";
      file: string;
      code: string;
      imports?: { from: string; names: string[] }[];
    }
  | {
      /** Splits a sequence into two adjacent sequences at `from` (parent-relative frame). */
      op: "splitSequence";
      target: SourceTarget;
      from: number;
      firstDuration: number;
      secondDuration: number;
    };

export interface PatchOptions {
  /** Expected SHA-1 etag of the source file; mismatch throws `etag-mismatch` (409). */
  expectedEtag?: string;
  /** Expected SHA-1 etag of an imported JSON data file when patching a `data` binding. */
  expectedDataEtag?: string;
  /** Compute the patched text without writing to disk. */
  dryRun?: boolean;
}

export interface PatchResult {
  ok: true;
  file: string;
  etag: string;
  previousEtag: string;
  /** When patching a JSON data file, the unchanged etag of the TS/TSX source file. */
  sourceEtag?: string;
  changed: boolean;
  text: string;
}

export type StudioErrorCode =
  | "etag-mismatch"
  | "expression-protected"
  | "node-referenced"
  | "target-not-found"
  | "syntax-error"
  | "path-invalid"
  | "project-exists"
  | "composition-invalid"
  | "bundle-failed"
  | "origin-forbidden"
  | "payload-too-large"
  | "unsupported";

/** Structured error thrown by the studio patcher and server APIs. */
export class StudioError extends Error {
  readonly code: StudioErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: StudioErrorCode, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = "StudioError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Computes a stable SHA-1 etag for file text. */
export function etagOf(text: string): string {
  return createHash("sha1").update(text, "utf8").digest("hex");
}

/** Folders inside a project that the studio's file and render APIs never touch (any letter case: macOS and Windows ignore it). */
const FORBIDDEN_SEGMENT = /(^|[\\/])(node_modules|\.git|\.reel|\.stack)([\\/]|$)/i;

/** The real path of `target`, or for one that does not exist yet, of its nearest existing ancestor plus the rest. */
function realpathNearest(target: string, label: string): string {
  let cur = resolve(target);
  const tail: string[] = [];
  for (;;) {
    let exists = true;
    try {
      lstatSync(cur);
    } catch {
      exists = false;
    }
    if (exists) {
      try {
        return join(realpathSync(cur), ...tail.toReversed());
      } catch {
        // The link is there but what it points to is not (or it loops): a write would go through it.
        throw new StudioError("path-invalid", `broken symlink is not allowed: ${label}`, 403);
      }
    }
    const parent = dirname(cur);
    if (parent === cur) return resolve(target);
    tail.push(basename(cur));
    cur = parent;
  }
}

/** Throws a 403 unless `target` is strictly inside `root` with every symlink followed; returns its real path from `root`. */
export function assertInsideRoot(root: string, target: string, label: string): string {
  const rel = relative(realpathNearest(root, root), realpathNearest(target, label));
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new StudioError("path-invalid", `path escapes root: ${label}`, 403);
  }
  return rel;
}

/**
 * The absolute path of `requested` in the project at `root`. Throws a 403 when it (or what it
 * links to) is outside the project or in one of the folders the studio never touches.
 */
export function resolveWorkspacePath(root: string, requested: string): string {
  const abs = resolve(root, requested);
  const real = assertInsideRoot(root, abs, requested);
  if (FORBIDDEN_SEGMENT.test(real) || FORBIDDEN_SEGMENT.test(relative(root, abs))) {
    throw new StudioError("path-invalid", `path is not allowed: ${requested}`, 403);
  }
  return abs;
}

// ---- Internal AST types & parser helpers ----

/** An OXC AST node (internal: the keyframe patcher in keyframes.ts reads them too). */
export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export interface ParsedFile {
  file: string;
  src: string;
  etag: string;
  program: AstNode;
  lineStarts: number[];
  dataBindings: Map<string, { file: string; path: (string | number)[] }>;
}

export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

function langOf(file: string): "ts" | "tsx" | "js" | "jsx" {
  const ext = extname(file).toLowerCase();
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx") return "jsx";
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return "js";
  return "ts";
}

function offsetOf(lineStarts: number[], srcLength: number, line: number, column: number): number {
  const idx = Math.max(0, Math.min(lineStarts.length - 1, line - 1));
  return Math.max(0, Math.min(srcLength, lineStarts[idx]! + Math.max(0, column - 1)));
}

export function walkAst(node: unknown, visit: (n: AstNode, ancestors: AstNode[]) => void, ancestors: AstNode[] = []): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit, ancestors);
    return;
  }
  const n = node as AstNode;
  if (typeof n.type === "string" && typeof n.start === "number" && typeof n.end === "number") {
    visit(n, ancestors);
    ancestors.push(n);
    for (const k of Object.keys(n)) {
      if (k === "type" || k === "start" || k === "end") continue;
      const v = n[k];
      if (v && typeof v === "object") walkAst(v, visit, ancestors);
    }
    ancestors.pop();
  }
}

/** Parses `file` once (optionally using cached text) and indexes JSON data imports + local aliases. */
export function parseSourceFile(file: string, source?: string): ParsedFile {
  const abs = resolve(file);
  const src = source ?? readFileSync(abs, "utf8");
  const parsed = parseSync(abs, src, { lang: langOf(abs) });
  if (parsed.errors.length) {
    const first = parsed.errors[0]!;
    throw new StudioError("syntax-error", `failed to parse ${file}: ${first.message}`, 400);
  }
  const program = parsed.program as unknown as AstNode;
  const lineStarts = computeLineStarts(src);
  const dataBindings = new Map<string, { file: string; path: (string | number)[] }>();
  const dir = dirname(abs);

  // 1. Collect `.json` imports.
  const body = (program.body as AstNode[] | undefined) ?? [];
  for (const stmt of body) {
    if (stmt.type !== "ImportDeclaration") continue;
    const sourceNode = stmt.source as { value?: unknown } | undefined;
    if (typeof sourceNode?.value !== "string" || !sourceNode.value.endsWith(".json")) continue;
    const jsonFile = resolve(dir, sourceNode.value);
    const specs = (stmt.specifiers as AstNode[] | undefined) ?? [];
    for (const sp of specs) {
      const local = (sp.local as { name?: string } | undefined)?.name;
      if (!local) continue;
      if (sp.type === "ImportDefaultSpecifier" || sp.type === "ImportNamespaceSpecifier") {
        dataBindings.set(local, { file: jsonFile, path: [] });
      } else if (sp.type === "ImportSpecifier") {
        const imported = sp.imported as { name?: string; value?: string } | undefined;
        const key = imported?.name ?? imported?.value ?? local;
        dataBindings.set(local, { file: jsonFile, path: [key] });
      }
    }
  }

  // 2. Collect simple aliases of JSON imports (`const { title } = data`, `const hero = data.items[0]`).
  if (dataBindings.size) {
    walkAst(program, (n) => {
      if (n.type !== "VariableDeclarator" || !n.init) return;
      const resolved = resolveDataRef(n.init as AstNode, dataBindings);
      if (!resolved) return;
      const id = n.id as AstNode;
      if (id.type === "Identifier" && typeof id.name === "string") {
        dataBindings.set(id.name, resolved);
      } else if (id.type === "ObjectPattern") {
        const props = (id.properties as AstNode[] | undefined) ?? [];
        for (const p of props) {
          if (p.type !== "Property" || p.computed) continue;
          const key = propKeyName(p.key as AstNode);
          const val = p.value as AstNode;
          if (key !== null && val.type === "Identifier" && typeof val.name === "string") {
            dataBindings.set(val.name, { file: resolved.file, path: [...resolved.path, key] });
          }
        }
      }
    });
  }

  return { file: abs, src, etag: etagOf(src), program, lineStarts, dataBindings };
}

export function propKeyName(node: AstNode | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") return node.name;
  if (node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "number")) return String(node.value);
  return null;
}

function jsxNameText(node: AstNode | undefined): string {
  if (!node) return "";
  if (node.type === "JSXIdentifier" && typeof node.name === "string") return node.name;
  if (node.type === "JSXMemberExpression") {
    return `${jsxNameText(node.object as AstNode)}.${jsxNameText(node.property as AstNode)}`;
  }
  return "";
}

function resolveDataRef(
  node: AstNode | undefined,
  bindings: Map<string, { file: string; path: (string | number)[] }>,
): { file: string; path: (string | number)[] } | null {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") {
    return bindings.get(node.name) ?? null;
  }
  if (node.type === "MemberExpression") {
    const base = resolveDataRef(node.object as AstNode, bindings);
    if (!base) return null;
    const prop = node.property as AstNode;
    if (!node.computed && prop.type === "Identifier" && typeof prop.name === "string") {
      return { file: base.file, path: [...base.path, prop.name] };
    }
    if (node.computed && prop.type === "Literal" && (typeof prop.value === "string" || typeof prop.value === "number")) {
      return { file: base.file, path: [...base.path, prop.value] };
    }
    return null;
  }
  if (node.type === "ParenthesizedExpression" || node.type === "TSAsExpression" || node.type === "TSNonNullExpression") {
    return resolveDataRef(node.expression as AstNode, bindings);
  }
  return null;
}

function readJsonInfo(file: string, path: (string | number)[]): { value: unknown; etag?: string } {
  if (!existsSync(file)) return { value: undefined };
  try {
    const text = readFileSync(file, "utf8");
    const etag = etagOf(text);
    let cur: unknown = JSON.parse(text);
    for (const seg of path) {
      if (cur == null || typeof cur !== "object") return { value: undefined, etag };
      cur = (cur as Record<string | number, unknown>)[seg];
    }
    return { value: cur, etag };
  } catch {
    return { value: undefined };
  }
}

export function evalLiteral(node: AstNode | undefined): { ok: true; value: unknown } | { ok: false } {
  if (!node) return { ok: false };
  if (node.type === "Literal") {
    if (typeof node.value === "string" || typeof node.value === "number" || typeof node.value === "boolean" || node.value === null) {
      return { ok: true, value: node.value };
    }
    return { ok: false };
  }
  if (node.type === "UnaryExpression" && (node.operator === "-" || node.operator === "+")) {
    const arg = evalLiteral(node.argument as AstNode);
    if (arg.ok && typeof arg.value === "number") {
      return { ok: true, value: node.operator === "-" ? -arg.value : +arg.value };
    }
    return { ok: false };
  }
  if (node.type === "TemplateLiteral") {
    const exprs = (node.expressions as AstNode[] | undefined) ?? [];
    const quasis = (node.quasis as { value?: { cooked?: string; raw?: string } }[] | undefined) ?? [];
    if (exprs.length === 0 && quasis.length === 1) {
      return { ok: true, value: quasis[0]!.value?.cooked ?? quasis[0]!.value?.raw ?? "" };
    }
    return { ok: false };
  }
  if (node.type === "ArrayExpression") {
    const elems = (node.elements as (AstNode | null)[] | undefined) ?? [];
    const out: unknown[] = [];
    for (const el of elems) {
      if (!el || el.type === "SpreadElement") return { ok: false };
      const r = evalLiteral(el);
      if (!r.ok) return { ok: false };
      out.push(r.value);
    }
    return { ok: true, value: out };
  }
  if (node.type === "ObjectExpression") {
    const props = (node.properties as AstNode[] | undefined) ?? [];
    const out: Record<string, unknown> = {};
    for (const p of props) {
      if (p.type !== "Property" || p.computed) return { ok: false };
      const key = propKeyName(p.key as AstNode);
      if (key === null) return { ok: false };
      const r = evalLiteral(p.value as AstNode);
      if (!r.ok) return { ok: false };
      out[key] = r.value;
    }
    return { ok: true, value: out };
  }
  if (node.type === "ParenthesizedExpression" || node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression") {
    return evalLiteral(node.expression as AstNode);
  }
  return { ok: false };
}

function classifyExpression(
  name: string,
  expr: AstNode,
  parsed: ParsedFile,
): PropBinding {
  const pos = lineColOf(parsed.lineStarts, expr.start);
  const raw = parsed.src.slice(expr.start, expr.end);
  const lit = evalLiteral(expr);
  if (lit.ok) {
    return { name, kind: "literal", value: lit.value, raw, editable: true, line: pos.line, column: pos.column };
  }
  const data = resolveDataRef(expr, parsed.dataBindings);
  if (data) {
    const info = readJsonInfo(data.file, data.path);
    return {
      name,
      kind: "data",
      value: info.value,
      raw,
      dataFile: data.file,
      dataPath: data.path,
      ...(info.etag ? { dataEtag: info.etag } : {}),
      editable: true,
      line: pos.line,
      column: pos.column,
    };
  }
  return { name, kind: "expression", raw, editable: false, line: pos.line, column: pos.column };
}

// ---- Target discovery ----

export interface TargetMatch {
  syntax: NodeSourceInfo["syntax"];
  node: AstNode;
  headerStart: number;
  headerEnd: number;
  ancestors: AstNode[];
  variableName?: string;
  tagName?: string;
}

const SEQUENCE_TAGS = new Set(["Sequence", "Series.Sequence", "TransitionSeries.Sequence"]);
const STAGE_CALL_HELPERS = new Set(["video", "svg", "path", "circle", "line", "barChart", "lineChart", "pieChart"]);

function findCandidates(parsed: ParsedFile): TargetMatch[] {
  const out: TargetMatch[] = [];
  walkAst(parsed.program, (n, ancestors) => {
    if (n.type === "JSXElement") {
      const opening = n.openingElement as AstNode;
      const tag = jsxNameText(opening.name as AstNode);
      if (!tag) return;
      const syntax: NodeSourceInfo["syntax"] = SEQUENCE_TAGS.has(tag) ? "jsx-sequence" : "jsx";
      out.push({
        syntax,
        node: n,
        headerStart: opening.start,
        headerEnd: opening.end,
        ancestors: [...ancestors],
        tagName: tag,
      });
      return;
    }
    if (n.type === "CallExpression") {
      const callee = n.callee as AstNode;
      let syntax: NodeSourceInfo["syntax"] | null = null;
      if (callee.type === "MemberExpression" && !callee.computed) {
        const prop = (callee.property as { name?: string } | undefined)?.name;
        if (prop === "node" || prop === "cover" || prop === "variableBlur") syntax = "stage-call";
        else if (prop === "sequence") syntax = "stage-sequence";
      } else if (callee.type === "Identifier" && typeof callee.name === "string" && STAGE_CALL_HELPERS.has(callee.name)) {
        syntax = "stage-call";
      }
      if (!syntax) return;
      const parent = ancestors[ancestors.length - 1];
      const variableName =
        parent?.type === "VariableDeclarator" && (parent.id as AstNode | undefined)?.type === "Identifier"
          ? ((parent.id as { name: string }).name)
          : undefined;
      out.push({
        syntax,
        node: n,
        headerStart: callee.start,
        headerEnd: callee.end,
        ancestors: [...ancestors],
        variableName,
      });
    }
  });
  return out;
}

export function findTarget(parsed: ParsedFile, line: number, column: number): TargetMatch | null {
  const targetOffset = offsetOf(parsed.lineStarts, parsed.src.length, line, column);
  const candidates = findCandidates(parsed);
  if (!candidates.length) return null;

  // 1. Exact hit inside header (JSX opening tag or call callee).
  // The end is not part of it: in `<a/><b/>` the place where one ends is where the next begins.
  const inHeader = candidates.filter((c) => c.headerStart <= targetOffset && targetOffset < c.headerEnd);
  if (inHeader.length) {
    inHeader.sort((a, b) => (a.headerEnd - a.headerStart) - (b.headerEnd - b.headerStart));
    return inHeader[0]!;
  }

  // 2. Candidate whose header starts on the exact target line: pick closest column.
  const onLine = candidates.filter((c) => lineColOf(parsed.lineStarts, c.headerStart).line === line);
  if (onLine.length) {
    onLine.sort((a, b) => Math.abs(a.headerStart - targetOffset) - Math.abs(b.headerStart - targetOffset));
    return onLine[0]!;
  }

  // 3. Innermost candidate whose full span contains targetOffset.
  const containing = candidates.filter((c) => c.node.start <= targetOffset && targetOffset <= c.node.end);
  if (containing.length) {
    containing.sort((a, b) => (a.node.end - a.node.start) - (b.node.end - b.node.start));
    return containing[0]!;
  }
  return null;
}

/** Finds dynamic property assignments (`varName.prop = ...`) inside the enclosing function scope. */
export function findDynamicAssignments(match: TargetMatch): Map<string, AstNode> {
  const out = new Map<string, AstNode>();
  if (!match.variableName) return out;
  const scope = match.ancestors
    .toReversed()
    .find((a) => a.type === "FunctionExpression" || a.type === "ArrowFunctionExpression" || a.type === "FunctionDeclaration")
    ?? match.ancestors[0];
  if (!scope) return out;
  const name = match.variableName;
  walkAst(scope, (n) => {
    if (n.type !== "AssignmentExpression") return;
    const left = n.left as AstNode;
    if (
      left.type === "MemberExpression" &&
      !left.computed &&
      (left.object as AstNode).type === "Identifier" &&
      (left.object as { name?: string }).name === name &&
      (left.property as AstNode).type === "Identifier"
    ) {
      const prop = (left.property as { name: string }).name;
      out.set(prop, n.right as AstNode);
    }
  });
  return out;
}

function inspectMatchProps(match: TargetMatch, parsed: ParsedFile): Record<string, PropBinding> {
  const props: Record<string, PropBinding> = {};
  if (match.syntax === "stage-call" || match.syntax === "stage-sequence") {
    const args = (match.node.arguments as AstNode[] | undefined) ?? [];
    // Helper calls like video(stage, src, opts) put options in arg[2], while stage.node(props) uses arg[0].
    const obj = args.find((a) => a.type === "ObjectExpression");
    if (obj) {
      for (const p of (obj.properties as AstNode[] | undefined) ?? []) {
        if (p.type !== "Property" || p.computed) continue;
        const key = propKeyName(p.key as AstNode);
        if (key === null) continue;
        props[key] = classifyExpression(key, p.value as AstNode, parsed);
      }
    }
    const dynamic = findDynamicAssignments(match);
    for (const [prop, rhs] of dynamic) {
      const pos = lineColOf(parsed.lineStarts, rhs.start);
      props[prop] = {
        name: prop,
        kind: "expression",
        raw: parsed.src.slice(rhs.start, rhs.end),
        editable: false,
        line: pos.line,
        column: pos.column,
      };
    }
    return props;
  }

  // JSX element (`<view>`, `<text>`, `<Sequence>`, `<Series.Sequence>`).
  const opening = match.node.openingElement as AstNode;
  const attrs = (opening.attributes as AstNode[] | undefined) ?? [];
  for (const attr of attrs) {
    if (attr.type !== "JSXAttribute") continue;
    const name = jsxNameText(attr.name as AstNode);
    if (!name || name === "data-loc" || name === "key" || name === "ref") continue;
    const pos = lineColOf(parsed.lineStarts, attr.start);
    const val = attr.value as AstNode | null;
    if (val === null) {
      props[name] = { name, kind: "literal", value: true, raw: "true", editable: true, line: pos.line, column: pos.column };
    } else if (val.type === "Literal") {
      props[name] = { name, kind: "literal", value: val.value, raw: parsed.src.slice(val.start, val.end), editable: true, line: pos.line, column: pos.column };
    } else if (val.type === "JSXExpressionContainer") {
      props[name] = classifyExpression(name, val.expression as AstNode, parsed);
    }
  }

  // For `<text>...</text>` without an explicit `text` attribute, inspect children for text binding.
  if (match.tagName === "text" && !("text" in props)) {
    const children = ((match.node.children as AstNode[] | undefined) ?? []).filter(
      (c) => !(c.type === "JSXText" && !(c.value as string).trim()),
    );
    if (children.length === 1) {
      const child = children[0]!;
      const pos = lineColOf(parsed.lineStarts, child.start);
      if (child.type === "JSXText") {
        props.text = {
          name: "text",
          kind: "literal",
          value: (child.value as string).trim(),
          raw: parsed.src.slice(child.start, child.end),
          editable: true,
          line: pos.line,
          column: pos.column,
        };
      } else if (child.type === "JSXExpressionContainer") {
        props.text = classifyExpression("text", child.expression as AstNode, parsed);
      }
    } else if (children.length > 1) {
      const first = children[0]!;
      const last = children[children.length - 1]!;
      const pos = lineColOf(parsed.lineStarts, first.start);
      props.text = {
        name: "text",
        kind: "expression",
        raw: parsed.src.slice(first.start, last.end),
        editable: false,
        line: pos.line,
        column: pos.column,
      };
    }
  }

  return props;
}

function classifyObjectProps(obj: AstNode, parsed: ParsedFile): Record<string, PropBinding> {
  const props: Record<string, PropBinding> = {};
  for (const p of (obj.properties as AstNode[] | undefined) ?? []) {
    if (p.type !== "Property" || p.computed) continue;
    const key = propKeyName(p.key as AstNode);
    if (key !== null) props[key] = classifyExpression(key, p.value as AstNode, parsed);
  }
  return props;
}

/** The composition's `audio` array in the source, or null when it has none or computes it. */
function findAudioArray(parsed: ParsedFile): AstNode | null {
  const cfg = findCompositionConfigObject(parsed);
  const prop = ((cfg?.properties as AstNode[] | undefined) ?? []).find((p) => p.type === "Property" && !p.computed && propKeyName(p.key as AstNode) === "audio");
  const value = prop?.value as AstNode | undefined;
  return value?.type === "ArrayExpression" ? value : null;
}

/**
 * The props of each track in the composition's `audio` list, as the source writes them; null for a
 * track that is no object literal. Null when the list itself is missing or computed (a spread
 * would move the places of the tracks after it).
 */
export function inspectAudio(parsed: ParsedFile): (Record<string, PropBinding> | null)[] | null {
  const elements = (findAudioArray(parsed)?.elements as (AstNode | null)[] | undefined) ?? null;
  if (!elements || elements.some((el) => !el || el.type === "SpreadElement")) return null;
  return elements.map((el) => (el!.type === "ObjectExpression" ? classifyObjectProps(el!, parsed) : null));
}

/** Inspects a node/sequence at 1-based `file:line:column` and classifies all its props. */
export function inspectNodeSource(
  file: string,
  line: number,
  column: number,
  parsedOrSource?: ParsedFile | string,
): NodeSourceInfo | null {
  const parsed =
    typeof parsedOrSource === "object" && parsedOrSource !== null
      ? parsedOrSource
      : parseSourceFile(file, parsedOrSource);
  const match = findTarget(parsed, line, column);
  if (!match) return null;
  const pos = lineColOf(parsed.lineStarts, match.headerStart);
  return {
    file: parsed.file,
    line: pos.line,
    column: pos.column,
    syntax: match.syntax,
    ...(match.variableName ? { variableName: match.variableName } : {}),
    ...(match.tagName ? { tagName: match.tagName } : {}),
    span: { start: match.node.start, end: match.node.end },
    endLine: lineColOf(parsed.lineStarts, match.node.end).line,
    props: inspectMatchProps(match, parsed),
    etag: parsed.etag,
  };
}

// ---- Exact byte-offset editing helpers ----

export function applyEdits(src: string, edits: TextEdit[]): string {
  const sorted = edits.toSorted((a, b) => b.start - a.start || b.end - a.end);
  let out = src;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

function lineIndentAt(src: string, offset: number): string {
  const nl = src.lastIndexOf("\n", Math.max(0, offset - 1));
  const lineStart = nl + 1;
  let i = lineStart;
  while (i < src.length && (src[i] === " " || src[i] === "\t")) i++;
  return src.slice(lineStart, i);
}

const VALID_JSX_ATTR = /^[A-Za-z_$][A-Za-z0-9_$-]*$/;
// The comma after a property, past any comments between them.
const TRAILING_COMMA_RE = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*,/;

function assertValidJsxAttr(key: string): void {
  if (!VALID_JSX_ATTR.test(key)) {
    throw new StudioError("unsupported", `invalid JSX attribute name: ${JSON.stringify(key)}`, 400);
  }
}

function formatKey(key: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

const RAW = Symbol("raw");

/** Source text written as is where a value goes (an easing call such as `Easing.out(Easing.cubic)`). */
export function rawCode(code: string): unknown {
  return { [RAW]: code };
}

function formatJsValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "object" && RAW in value) return (value as { [RAW]: string })[RAW];
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map(formatJsValue).join(", ")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (!entries.length) return "{}";
    return `{ ${entries.map(([k, v]) => `${formatKey(k)}: ${formatJsValue(v)}`).join(", ")} }`;
  }
  return "undefined";
}

function formatJsxAttrValue(value: unknown): string {
  // A JSX string has no escapes (a quote ends it) and decodes `&` entities: such text goes in braces.
  if (typeof value === "string" && !/["\\&\p{Cc}]/u.test(value)) return `"${value}"`;
  return `{${formatJsValue(value)}}`;
}

/** Whether `text` would not read back the same as plain text between JSX tags. */
function needsJsxExpression(text: string): boolean {
  return /[{}<>&\r\n]|^\s|\s$|^$/.test(text);
}

export function patchObjectProp(
  obj: AstNode,
  src: string,
  key: string,
  value: unknown,
  parsed: ParsedFile,
): TextEdit {
  const props = (obj.properties as AstNode[] | undefined) ?? [];
  const existing = props.find((p) => p.type === "Property" && !p.computed && propKeyName(p.key as AstNode) === key);
  if (existing) {
    const binding = classifyExpression(key, existing.value as AstNode, parsed);
    if (binding.kind === "expression") {
      throw new StudioError(
        "expression-protected",
        `property ${JSON.stringify(key)} is computed by an expression (${binding.raw}) and cannot be overwritten`,
        422,
        { prop: key, raw: binding.raw },
      );
    }
    if (value === undefined) {
      // Remove property and its surrounding comma/spacing cleanly.
      let start = existing.start;
      let end = existing.end;
      while (end < obj.end - 1 && (src[end] === " " || src[end] === "\t")) end++;
      if (src[end] === ",") {
        end++;
        if (src[end] === " ") end++;
      } else {
        // No trailing comma: trim preceding comma if this was the last property.
        let before = start;
        while (before > obj.start + 1 && /\s/.test(src[before - 1]!)) before--;
        if (src[before - 1] === ",") start = before - 1;
      }
      return { start, end, text: "" };
    }
    if (existing.shorthand) {
      return { start: existing.start, end: existing.end, text: `${formatKey(key)}: ${formatJsValue(value)}` };
    }
    const valNode = existing.value as AstNode;
    return { start: valNode.start, end: valNode.end, text: formatJsValue(value) };
  }

  if (value === undefined) return { start: obj.end - 1, end: obj.end - 1, text: "" };

  // Insert new property into `obj`.
  const inner = src.slice(obj.start + 1, obj.end - 1);
  const formatted = `${formatKey(key)}: ${formatJsValue(value)}`;
  if (!props.length) {
    if (inner.includes("\n")) {
      const baseIndent = lineIndentAt(src, obj.start);
      return { start: obj.end - 1, end: obj.end - 1, text: `${baseIndent}  ${formatted},\n${baseIndent}` };
    }
    return { start: obj.start + 1, end: obj.end - 1, text: ` ${formatted} ` };
  }

  const last = props[props.length - 1]!;
  const afterLast = src.slice(last.end, obj.end - 1);
  const commaMatch = TRAILING_COMMA_RE.exec(afterLast);
  const hasComma = commaMatch !== null;
  const multiline = src.slice(obj.start, obj.end).includes("\n");
  if (multiline) {
    const propIndent = lineIndentAt(src, last.start);
    const afterComma = commaMatch ? last.end + commaMatch[0].length : last.end;
    // Stay after any inline comment on the last property's line.
    const restOfLine = src.slice(afterComma, obj.end - 1);
    const nlIndex = restOfLine.indexOf("\n");
    const insertAt = nlIndex >= 0 ? afterComma + nlIndex : afterComma;
    const prefix = hasComma ? "" : ",";
    // If there was no comma and an inline comment followed on the same line, place the comma right at `last.end`.
    if (!hasComma && nlIndex >= 0 && restOfLine.slice(0, nlIndex).trim().length > 0) {
      return {
        start: last.end,
        end: insertAt,
        text: `,${src.slice(last.end, insertAt)}\n${propIndent}${formatted},`,
      };
    }
    return {
      start: insertAt,
      end: insertAt,
      text: `${prefix}\n${propIndent}${formatted}${hasComma ? "," : ""}`,
    };
  }

  // Single-line object `{ x: 10, y: 20 }`: insert right after `last` (or its trailing comma).
  if (commaMatch) {
    const commaOffset = last.end + commaMatch[0].length;
    return { start: commaOffset, end: commaOffset, text: ` ${formatted},` };
  }
  return { start: last.end, end: last.end, text: `, ${formatted}` };
}

function patchJsxProp(
  el: AstNode,
  src: string,
  key: string,
  value: unknown,
  parsed: ParsedFile,
  allowInlineData: boolean,
): TextEdit {
  assertValidJsxAttr(key);
  const opening = el.openingElement as AstNode;
  const attrs = (opening.attributes as AstNode[] | undefined) ?? [];
  const existing = attrs.find((a) => a.type === "JSXAttribute" && jsxNameText(a.name as AstNode) === key);

  if (existing) {
    const val = existing.value as AstNode | null;
    if (val?.type === "JSXExpressionContainer") {
      const binding = classifyExpression(key, val.expression as AstNode, parsed);
      if (binding.kind === "expression") {
        throw new StudioError(
          "expression-protected",
          `prop ${JSON.stringify(key)} is computed by an expression (${binding.raw}) and cannot be overwritten`,
          422,
          { prop: key, raw: binding.raw },
        );
      }
      if (binding.kind === "data" && !allowInlineData) {
        throw new StudioError("unsupported", "data prop should be patched via JSON data path", 400);
      }
    }
    if (value === undefined) {
      let start = existing.start;
      while (start > opening.start && (src[start - 1] === " " || src[start - 1] === "\t")) start--;
      return { start, end: existing.end, text: "" };
    }
    if (val === null) {
      if (value === true) return { start: existing.start, end: existing.start, text: "" };
      return { start: existing.start, end: existing.end, text: `${key}=${formatJsxAttrValue(value)}` };
    }
    return { start: val.start, end: val.end, text: formatJsxAttrValue(value) };
  }

  // If setting `text` on `<text>Hello</text>` where children hold a static JSXText, edit the child directly.
  if (key === "text" && jsxNameText(opening.name as AstNode) === "text") {
    const children = ((el.children as AstNode[] | undefined) ?? []).filter(
      (c) => !(c.type === "JSXText" && !(c.value as string).trim()),
    );
    if (children.length === 1 && children[0]!.type === "JSXText" && typeof value === "string") {
      const child = children[0]!;
      const needsExpr = needsJsxExpression(value);
      const raw = src.slice(child.start, child.end);
      const lead = /^\s*/.exec(raw)?.[0] ?? "";
      const trail = /\s*$/.exec(raw)?.[0] ?? "";
      return {
        start: child.start,
        end: child.end,
        text: `${lead}${needsExpr ? `{${JSON.stringify(value)}}` : value}${trail}`,
      };
    }
    if (children.length > 0) {
      const exprChild = children.length === 1 && children[0]!.type === "JSXExpressionContainer" ? children[0]! : null;
      if (exprChild) {
        const binding = classifyExpression("text", exprChild.expression as AstNode, parsed);
        if (binding.kind === "expression") {
          throw new StudioError(
            "expression-protected",
            `text child is computed by an expression (${binding.raw}) and cannot be overwritten`,
            422,
            { prop: "text", raw: binding.raw },
          );
        }
        if (binding.kind === "literal" || allowInlineData) {
          return {
            start: exprChild.start,
            end: exprChild.end,
            text: typeof value === "string" && !needsJsxExpression(value) ? value : `{${formatJsValue(value)}}`,
          };
        }
      } else {
        throw new StudioError(
          "expression-protected",
          "text element has dynamic children and cannot be overwritten",
          422,
          { prop: "text" },
        );
      }
    }
  }

  if (value === undefined) return { start: opening.end, end: opening.end, text: "" };

  // Insert new attribute right before `/>` or `>`.
  const closeLen = opening.selfClosing ? 2 : 1;
  let insertAt = opening.end - closeLen;
  while (insertAt > opening.start && (src[insertAt - 1] === " " || src[insertAt - 1] === "\t")) insertAt--;
  return { start: insertAt, end: insertAt, text: ` ${key}=${formatJsxAttrValue(value)}` };
}

function patchJsonFile(
  file: string,
  path: (string | number)[],
  value: unknown,
  dryRun: boolean,
  sourceEtag: string,
  expectedDataEtag?: string,
  text?: string,
): PatchResult {
  const abs = resolve(file);
  if (!existsSync(abs)) {
    throw new StudioError("target-not-found", `data file not found: ${file}`, 404);
  }
  const src = text ?? readFileSync(abs, "utf8");
  const prevEtag = etagOf(src);
  if (expectedDataEtag && expectedDataEtag !== prevEtag) {
    throw new StudioError(
      "etag-mismatch",
      `data file changed on disk (expected ${expectedDataEtag}, found ${prevEtag})`,
      409,
      { currentEtag: prevEtag, expectedEtag: expectedDataEtag },
    );
  }
  let doc: unknown;
  try {
    doc = JSON.parse(src);
  } catch (e) {
    throw new StudioError("syntax-error", `invalid JSON in ${file}: ${(e as Error).message}`, 400);
  }
  if (!path.length) {
    doc = value;
  } else {
    let cur: unknown = doc;
    for (let i = 0; i < path.length - 1; i++) {
      const seg = path[i]!;
      if (cur == null || typeof cur !== "object") {
        throw new StudioError("target-not-found", `data path ${path.join(".")} not found in ${file}`, 404);
      }
      cur = (cur as Record<string | number, unknown>)[seg];
    }
    if (cur == null || typeof cur !== "object") {
      throw new StudioError("target-not-found", `data path ${path.join(".")} not found in ${file}`, 404);
    }
    (cur as Record<string | number, unknown>)[path[path.length - 1]!] = value;
  }
  const indentMatch = /^([ \t]+)"/m.exec(src);
  const indent = indentMatch ? indentMatch[1]! : "  ";
  const trailing = src.endsWith("\n") ? "\n" : "";
  const next = JSON.stringify(doc, null, indent) + trailing;
  const changed = next !== src;
  if (changed && !dryRun) writeFileSync(abs, next, "utf8");
  return { ok: true, file: abs, etag: etagOf(next), previousEtag: prevEtag, sourceEtag, changed, text: next };
}

export function findCompositionConfigObject(parsed: ParsedFile): AstNode | null {
  let found: AstNode | null = null;
  walkAst(parsed.program, (n) => {
    if (found || n.type !== "CallExpression") return;
    const callee = n.callee as AstNode;
    if (
      callee.type === "Identifier" &&
      (callee.name === "defineComposition" || callee.name === "defineSolidComposition" || callee.name === "defineReactComposition")
    ) {
      const first = (n.arguments as AstNode[] | undefined)?.[0];
      if (first?.type === "ObjectExpression") found = first;
    }
  });
  return found;
}

function isJsxComposition(parsed: ParsedFile): boolean {
  let jsx = false;
  walkAst(parsed.program, (n) => {
    if (n.type === "CallExpression") {
      const callee = n.callee as AstNode;
      if (callee.type === "Identifier" && (callee.name === "defineSolidComposition" || callee.name === "defineReactComposition")) {
        jsx = true;
      }
    }
  });
  return jsx || parsed.file.endsWith(".tsx") || parsed.file.endsWith(".jsx");
}

function removeLineSpan(src: string, start: number, end: number): TextEdit {
  let s = start;
  let e = end;
  // Consume leading spaces/tabs on the same line if nothing precedes the node on that line.
  let lineStart = s;
  while (lineStart > 0 && (src[lineStart - 1] === " " || src[lineStart - 1] === "\t")) lineStart--;
  const onlyLeading = lineStart === 0 || src[lineStart - 1] === "\n";
  // Consume trailing spaces/tabs and a single newline if nothing follows on that line.
  let lineEnd = e;
  while (lineEnd < src.length && (src[lineEnd] === " " || src[lineEnd] === "\t")) lineEnd++;
  const onlyTrailing = lineEnd === src.length || src[lineEnd] === "\n" || src[lineEnd] === "\r";
  if (onlyLeading && onlyTrailing) {
    s = lineStart;
    if (src[lineEnd] === "\r" && src[lineEnd + 1] === "\n") e = lineEnd + 2;
    else if (src[lineEnd] === "\n") e = lineEnd + 1;
    else e = lineEnd;
  }
  return { start: s, end: e, text: "" };
}

function countIdentifierRefs(program: AstNode, name: string, excludeStart: number, excludeEnd: number): number {
  let count = 0;
  walkAst(program, (n, ancestors) => {
    if (n.type !== "Identifier" || n.name !== name) return;
    if (n.start >= excludeStart && n.end <= excludeEnd) return;
    const parent = ancestors[ancestors.length - 1];
    // Property key `{ title: ... }` or `obj.title` is not a reference to variable `title`.
    if (parent?.type === "Property" && parent.key === n && !parent.computed && !parent.shorthand) return;
    if (parent?.type === "MemberExpression" && parent.property === n && !parent.computed) return;
    count++;
  });
  return count;
}

function formatNewNodeSnippet(
  isJsx: boolean,
  kind: "view" | "text" | "sequence",
  props: Record<string, unknown>,
  indent: string,
  stageId: string,
  varName?: string,
): string {
  if (isJsx) {
    if (kind === "sequence") {
      const from = typeof props.from === "number" ? props.from : 0;
      const dur = typeof props.durationInFrames === "number" ? props.durationInFrames : 60;
      return `${indent}<Sequence from={${from}} durationInFrames={${dur}}>\n${indent}  \n${indent}</Sequence>`;
    }
    const tag = kind === "text" ? "text" : "view";
    const entries = Object.entries(props).filter(([, v]) => v !== undefined);
    for (const [k] of entries) assertValidJsxAttr(k);
    const attrs = entries.map(([k, v]) => `${k}=${formatJsxAttrValue(v)}`).join(" ");
    return `${indent}<${tag}${attrs ? ` ${attrs}` : ""} />`;
  }
  if (kind === "sequence") {
    const from = typeof props.from === "number" ? props.from : 0;
    const dur = typeof props.durationInFrames === "number" ? props.durationInFrames : 60;
    return `${indent}${stageId}.sequence({ from: ${from}, durationInFrames: ${dur} }, (s) => {\n${indent}  \n${indent}});`;
  }
  const safeName = varName && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(varName) ? `const ${varName} = ` : "";
  const entries = Object.entries(props).filter(([, v]) => v !== undefined);
  const body = entries.length ? `{ ${entries.map(([k, v]) => `${formatKey(k)}: ${formatJsValue(v)}`).join(", ")} }` : "{}";
  return `${indent}${safeName}${stageId}.node(${body});`;
}

function findSetupBlock(parsed: ParsedFile): { block: AstNode; stageId: string } | null {
  const cfg = findCompositionConfigObject(parsed);
  if (!cfg) return null;
  const props = (cfg.properties as AstNode[] | undefined) ?? [];
  const setupProp = props.find((p) => p.type === "Property" && !p.computed && propKeyName(p.key as AstNode) === "setup");
  if (!setupProp) return null;
  const fn = setupProp.value as AstNode;
  if ((fn.type !== "FunctionExpression" && fn.type !== "ArrowFunctionExpression") || (fn.body as AstNode)?.type !== "BlockStatement") {
    return null;
  }
  const firstParam = (fn.params as AstNode[] | undefined)?.[0];
  const stageId = firstParam?.type === "Identifier" && typeof firstParam.name === "string" ? firstParam.name : "stage";
  return { block: fn.body as AstNode, stageId };
}

function findRootJsxElement(parsed: ParsedFile): AstNode | null {
  let root: AstNode | null = null;
  const cfg = findCompositionConfigObject(parsed);
  const scope = cfg ?? parsed.program;
  walkAst(scope, (n) => {
    if (!root && n.type === "JSXElement") root = n;
  });
  return root;
}

function insertInsideJsx(el: AstNode, src: string, snippetForIndent: (childIndent: string) => string): TextEdit {
  const opening = el.openingElement as AstNode;
  const parentIndent = lineIndentAt(src, el.start);
  const childIndent = parentIndent + "  ";
  const snippet = snippetForIndent(childIndent);
  if (opening.selfClosing) {
    const tag = jsxNameText(opening.name as AstNode);
    return {
      start: opening.end - 2,
      end: el.end,
      text: `>\n${snippet}\n${parentIndent}</${tag}>`,
    };
  }
  const closing = el.closingElement as AstNode;
  let insertAt = closing.start;
  while (insertAt > opening.end && (src[insertAt - 1] === " " || src[insertAt - 1] === "\t")) insertAt--;
  const needsLeadingNl = insertAt > 0 && src[insertAt - 1] !== "\n";
  return {
    start: insertAt,
    end: insertAt,
    text: `${needsLeadingNl ? "\n" : ""}${snippet}\n`,
  };
}

function insertInsideBlock(block: AstNode, src: string, snippetForIndent: (stmtIndent: string) => string): TextEdit {
  const body = (block.body as AstNode[] | undefined) ?? [];
  const blockIndent = lineIndentAt(src, block.start);
  const stmtIndent = body.length ? lineIndentAt(src, body[0]!.start) : blockIndent + "  ";
  const snippet = snippetForIndent(stmtIndent);
  // Insert right before a final `return` statement (e.g. `return (frame) => { ... }`), else before `}`.
  const last = body[body.length - 1];
  if (last?.type === "ReturnStatement") {
    let at = last.start;
    while (at > block.start && (src[at - 1] === " " || src[at - 1] === "\t")) at--;
    return { start: at, end: at, text: `${snippet}\n` };
  }
  let at = block.end - 1;
  while (at > block.start && (src[at - 1] === " " || src[at - 1] === "\t")) at--;
  const needsNl = at > block.start && src[at - 1] !== "\n";
  return { start: at, end: at, text: `${needsNl ? "\n" : ""}${snippet}\n` };
}

/** `setProps`: each prop patched in turn on the text so far, all in one file. */
function applySetProps(op: Extract<PatchOperation, { op: "setProps" }>, parsed: ParsedFile, options: PatchOptions): PatchResult {
  const entries = Object.entries(op.props);
  const match = findTarget(parsed, op.target.line, op.target.column);
  if (!match) throw new StudioError("target-not-found", `no editable node found at ${parsed.file}:${op.target.line}:${op.target.column}`, 404);
  const bindings = inspectMatchProps(match, parsed);
  const files = new Set(entries.map(([k]) => (bindings[k]?.kind === "data" ? bindings[k].dataFile : parsed.file)));
  if (files.size > 1) throw new StudioError("unsupported", "these props are in different files: patch each file on its own", 422);
  // Every prop is checked before anything is made, so a refused one leaves nothing half done.
  let source = parsed.src;
  let data = null as { file: string; text: string; before: string } | null;
  for (const [prop, value] of entries) {
    const result: PatchResult = applyPatch(
      { op: "setProp", target: op.target, prop, value },
      { dryRun: true, expectedDataEtag: data ? undefined : options.expectedDataEtag },
      { source, data: data?.text },
    );
    if (bindings[prop]?.kind === "data") data = { file: result.file, text: result.text, before: data?.before ?? result.previousEtag };
    else source = result.text;
  }
  if (!data) return finalizePatch(parsed, source, options.dryRun === true);
  const changed = etagOf(data.text) !== data.before;
  if (changed && !options.dryRun) writeFileSync(data.file, data.text, "utf8");
  return { ok: true, file: data.file, etag: etagOf(data.text), previousEtag: data.before, sourceEtag: parsed.etag, changed, text: data.text };
}

/** `setAudio`, `addAudio` and `deleteAudio`: edits of the composition's `audio` list. */
function applyAudio(op: Extract<PatchOperation, { op: "setAudio" | "addAudio" | "deleteAudio" }>, parsed: ParsedFile, dryRun: boolean): PatchResult {
  const list = findAudioArray(parsed);
  const cfg = findCompositionConfigObject(parsed);
  if (!cfg) throw new StudioError("target-not-found", `no defineComposition({...}) call found in ${parsed.file}`, 404);
  const hasAudio = ((cfg.properties as AstNode[] | undefined) ?? []).some((p) => p.type === "Property" && propKeyName(p.key as AstNode) === "audio");
  if (!list) {
    if (op.op !== "addAudio") throw new StudioError("target-not-found", "the composition has no audio list written out in its config", 404);
    if (hasAudio) throw new StudioError("expression-protected", "the composition's audio list is computed by an expression", 422, { prop: "audio" });
    return finalizePatch(parsed, applyEdits(parsed.src, [patchObjectProp(cfg, parsed.src, "audio", [op.props], parsed)]), dryRun);
  }
  const elements = (list.elements as (AstNode | null)[] | undefined) ?? [];
  if (op.op === "addAudio") {
    const last = elements.at(-1);
    const text = formatJsValue(op.props);
    if (!last) return finalizePatch(parsed, applyEdits(parsed.src, [{ start: list.start, end: list.end, text: `[${text}]` }]), dryRun);
    const multiline = parsed.src.slice(list.start, list.end).includes("\n");
    const gap = multiline ? `,\n${lineIndentAt(parsed.src, last.start)}` : ", ";
    return finalizePatch(parsed, applyEdits(parsed.src, [{ start: last.end, end: last.end, text: `${gap}${text}` }]), dryRun);
  }
  const target = elements[op.index];
  if (!target || elements.some((el) => el?.type === "SpreadElement")) throw new StudioError("target-not-found", `no audio track ${op.index} in the config`, 404);
  if (op.op === "deleteAudio") {
    const next = elements[op.index + 1];
    const prev = elements[op.index - 1];
    const edit = next ? { start: target.start, end: next.start, text: "" } : { start: prev ? prev.end : target.start, end: target.end, text: "" };
    return finalizePatch(parsed, applyEdits(parsed.src, [edit]), dryRun);
  }
  let working = parsed.src;
  for (const [key, value] of Object.entries(op.props)) {
    const cur = parseSourceFile(parsed.file, working);
    const el = (findAudioArray(cur)!.elements as AstNode[])[op.index]!;
    if (el.type !== "ObjectExpression") throw new StudioError("expression-protected", `audio track ${op.index} is computed by an expression`, 422, { prop: key });
    if (classifyObjectProps(el, cur)[key]?.kind === "data") throw new StudioError("unsupported", `audio ${key} comes from a data file: edit it there`, 422, { prop: key });
    working = applyEdits(working, [patchObjectProp(el, working, key, value ?? undefined, cur)]);
  }
  return finalizePatch(parsed, working, dryRun);
}

/** `setDefaultProps`: each key set in the config's `props` object literal, on the text so far. */
function applyDefaultProps(op: Extract<PatchOperation, { op: "setDefaultProps" }>, parsed: ParsedFile, dryRun: boolean): PatchResult {
  const cfg = findCompositionConfigObject(parsed);
  if (!cfg) throw new StudioError("target-not-found", `no defineComposition({...}) call found in ${parsed.file}`, 404);
  for (const [key, value] of Object.entries(op.props)) {
    if (!["string", "number", "boolean"].includes(typeof value)) throw new StudioError("unsupported", `input prop ${JSON.stringify(key)} must be a string, a number or a boolean`, 422);
  }
  const propsOf = (cur: ParsedFile) =>
    ((findCompositionConfigObject(cur)!.properties as AstNode[] | undefined) ?? []).find((p) => p.type === "Property" && !p.computed && propKeyName(p.key as AstNode) === "props");
  const existing = propsOf(parsed);
  if (!existing) return finalizePatch(parsed, applyEdits(parsed.src, [patchObjectProp(cfg, parsed.src, "props", op.props, parsed)]), dryRun);
  if ((existing.value as AstNode).type !== "ObjectExpression") {
    throw new StudioError("expression-protected", "the composition's props are computed by an expression: edit them in the code", 422, { prop: "props" });
  }
  let working = parsed.src;
  for (const [key, value] of Object.entries(op.props)) {
    const cur = parseSourceFile(parsed.file, working);
    const obj = propsOf(cur)!.value as AstNode;
    working = applyEdits(working, [patchObjectProp(obj, working, key, value, cur)]);
  }
  return finalizePatch(parsed, working, dryRun);
}

/** `insertCode`: statements into `setup` before its final `return`, and the named imports they use. */
function applyInsertCode(op: Extract<PatchOperation, { op: "insertCode" }>, parsed: ParsedFile, dryRun: boolean): PatchResult {
  if (typeof op.code !== "string" || !op.code.trim()) throw new StudioError("unsupported", "no code to insert", 400);
  const setup = findSetupBlock(parsed);
  if (!setup) throw new StudioError("target-not-found", `no setup(stage) block found in ${parsed.file}: blocks go into a stage composition's setup`, 404);
  const lines = op.code.replace(/\$stage\b/g, setup.stageId).replace(/\s+$/, "").split("\n");
  const edits: TextEdit[] = [insertInsideBlock(setup.block, parsed.src, (indent) => lines.map((l) => (l ? indent + l : "")).join("\n"))];
  const body = (parsed.program.body as AstNode[] | undefined) ?? [];
  const imports = body.filter((s) => s.type === "ImportDeclaration");
  const added: string[] = [];
  for (const want of op.imports ?? []) {
    const decl = imports.find((d) => (d.source as { value?: unknown }).value === want.from && d.importKind !== "type");
    const specs = ((decl?.specifiers as AstNode[] | undefined) ?? []);
    const have = new Set(specs.map((sp) => (sp.local as { name?: string } | undefined)?.name));
    const missing = want.names.filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && !have.has(n));
    if (!missing.length) continue;
    const named = specs.filter((sp) => sp.type === "ImportSpecifier");
    if (decl && named.length) {
      const last = named.at(-1)!;
      edits.push({ start: last.end, end: last.end, text: `, ${missing.join(", ")}` });
    } else added.push(`import { ${missing.join(", ")} } from ${JSON.stringify(want.from)};`);
  }
  if (added.length) {
    const after = imports.at(-1);
    edits.push(after ? { start: after.end, end: after.end, text: `\n${added.join("\n")}` } : { start: 0, end: 0, text: `${added.join("\n")}\n` });
  }
  return finalizePatch(parsed, applyEdits(parsed.src, edits), dryRun);
}

/** Splits a stage or JSX sequence into two consecutive sequences with updated timing. */
function applySplitSequence(
  op: Extract<PatchOperation, { op: "splitSequence" }>,
  parsed: ParsedFile,
  dryRun: boolean,
): PatchResult {
  if (op.firstDuration < 1 || op.secondDuration < 1) {
    throw new StudioError("unsupported", "split sequence halves must each last at least 1 frame", 422);
  }
  const match = findTarget(parsed, op.target.line, op.target.column);
  if (!match || (match.syntax !== "stage-sequence" && match.syntax !== "jsx-sequence")) {
    throw new StudioError("target-not-found", `no sequence found at ${parsed.file}:${op.target.line}:${op.target.column}`, 404);
  }
  const isSeries = match.tagName === "Series.Sequence" || match.tagName === "TransitionSeries.Sequence";
  const props = inspectMatchProps(match, parsed);
  if (props.durationInFrames?.kind === "expression") {
    throw new StudioError("expression-protected", `durationInFrames is computed by an expression (${props.durationInFrames.raw})`, 422, { prop: "durationInFrames", raw: props.durationInFrames.raw });
  }
  if (!isSeries && props.from?.kind === "expression") {
    throw new StudioError("expression-protected", `from is computed by an expression (${props.from.raw})`, 422, { prop: "from", raw: props.from.raw });
  }

  let spanStart = match.node.start;
  let spanEnd = match.node.end;
  if (match.syntax === "stage-sequence") {
    const parent = match.ancestors[match.ancestors.length - 1];
    if (parent?.type !== "ExpressionStatement") {
      throw new StudioError("unsupported", "only standalone sequence statements can be split cleanly", 422);
    }
    spanStart = parent.start;
    spanEnd = parent.end;
  }

  const indent = lineIndentAt(parsed.src, spanStart);
  const cloneText = parsed.src.slice(spanStart, spanEnd);
  const insertOffset = spanEnd;
  const cloneHeaderDelta = match.headerStart - spanStart;
  const inserted = `\n${indent}${cloneText}`;
  let working = applyEdits(parsed.src, [{ start: insertOffset, end: insertOffset, text: inserted }]);

  // Patch the inserted second half first (located after the original, so original offsets never move).
  const cloneStart = insertOffset + 1 + indent.length;
  const clonePos = lineColOf(computeLineStarts(working), cloneStart + cloneHeaderDelta);
  const secondPairs: [string, number][] = isSeries
    ? [["durationInFrames", op.secondDuration]]
    : [
        ["from", op.from],
        ["durationInFrames", op.secondDuration],
      ];
  for (const [k, v] of secondPairs) {
    const cur = parseSourceFile(parsed.file, working);
    const m = findTarget(cur, clonePos.line, clonePos.column);
    if (!m) throw new StudioError("target-not-found", `split sequence clone moved while patching ${k}`, 500);
    if (m.syntax === "stage-sequence") {
      const obj = ((m.node.arguments as AstNode[] | undefined) ?? []).find((a) => a.type === "ObjectExpression");
      if (!obj) throw new StudioError("unsupported", "sequence timing is not an inline object literal", 422);
      working = applyEdits(working, [patchObjectProp(obj, working, k, v, cur)]);
    } else {
      working = applyEdits(working, [patchJsxProp(m.node, working, k, v, cur, true)]);
    }
  }

  // Patch the original first half's durationInFrames.
  const curOrig = parseSourceFile(parsed.file, working);
  const origMatch = findTarget(curOrig, op.target.line, op.target.column);
  if (!origMatch) throw new StudioError("target-not-found", "original sequence moved while splitting", 500);
  if (origMatch.syntax === "stage-sequence") {
    const obj = ((origMatch.node.arguments as AstNode[] | undefined) ?? []).find((a) => a.type === "ObjectExpression");
    if (!obj) throw new StudioError("unsupported", "sequence timing is not an inline object literal", 422);
    working = applyEdits(working, [patchObjectProp(obj, working, "durationInFrames", op.firstDuration, curOrig)]);
  } else {
    working = applyEdits(working, [patchJsxProp(origMatch.node, working, "durationInFrames", op.firstDuration, curOrig, true)]);
  }

  return finalizePatch(parsed, working, dryRun);
}

/** Applies a structured patch operation to a composition file (or imported JSON data file). */
export function applyPatch(
  op: PatchOperation,
  options: PatchOptions = {},
  /** The text to patch instead of the file's on disk (and of the data file's): the steps of `setProps`. */
  text: { source?: string; data?: string } = {},
): PatchResult {
  const file = resolve("target" in op ? op.target.file : op.file);
  if (!existsSync(file)) throw new StudioError("target-not-found", `file not found: ${file}`, 404);
  const parsed = parseSourceFile(file, text.source);
  if (options.expectedEtag && options.expectedEtag !== parsed.etag) {
    throw new StudioError(
      "etag-mismatch",
      `file changed on disk (expected ${options.expectedEtag}, found ${parsed.etag})`,
      409,
      { currentEtag: parsed.etag, expectedEtag: options.expectedEtag },
    );
  }

  if (op.op === "setProps") return applySetProps(op, parsed, options);
  if (op.op === "setAudio" || op.op === "addAudio" || op.op === "deleteAudio") return applyAudio(op, parsed, options.dryRun === true);
  if (op.op === "splitSequence") return applySplitSequence(op, parsed, options.dryRun === true);
  if (op.op === "setDefaultProps") return applyDefaultProps(op, parsed, options.dryRun === true);
  if (op.op === "insertCode") return applyInsertCode(op, parsed, options.dryRun === true);

  let edits: TextEdit[] = [];

  if (op.op === "setProp") {
    const match = findTarget(parsed, op.target.line, op.target.column);
    if (!match) {
      throw new StudioError("target-not-found", `no editable node found at ${file}:${op.target.line}:${op.target.column}`, 404);
    }
    const inspected = inspectMatchProps(match, parsed);
    const existing = inspected[op.prop];
    if (existing?.kind === "expression") {
      throw new StudioError(
        "expression-protected",
        `property ${JSON.stringify(op.prop)} is computed by an expression (${existing.raw}) and cannot be overwritten`,
        422,
        { prop: op.prop, raw: existing.raw },
      );
    }
    if (existing?.kind === "data" && op.dataMode !== "inline" && existing.dataFile && existing.dataPath) {
      return patchJsonFile(existing.dataFile, existing.dataPath, op.value, options.dryRun === true, parsed.etag, options.expectedDataEtag, text.data);
    }
    if (match.syntax === "stage-call" || match.syntax === "stage-sequence") {
      const args = (match.node.arguments as AstNode[] | undefined) ?? [];
      const obj = args.find((a) => a.type === "ObjectExpression");
      if (obj) {
        edits = [patchObjectProp(obj, parsed.src, op.prop, op.value, parsed)];
      } else if (args.length === 0) {
        const parenEnd = match.node.end - 1;
        edits = [{ start: parenEnd, end: parenEnd, text: `{ ${formatKey(op.prop)}: ${formatJsValue(op.value)} }` }];
      } else {
        throw new StudioError(
          "unsupported",
          `node call at ${file}:${op.target.line}:${op.target.column} does not use an inline props object`,
          422,
        );
      }
    } else {
      edits = [patchJsxProp(match.node, parsed.src, op.prop, op.value, parsed, op.dataMode === "inline")];
    }
  } else if (op.op === "setSequenceTiming") {
    const match = findTarget(parsed, op.target.line, op.target.column);
    if (!match || (match.syntax !== "stage-sequence" && match.syntax !== "jsx-sequence")) {
      throw new StudioError("target-not-found", `no sequence found at ${file}:${op.target.line}:${op.target.column}`, 404);
    }
    if (
      op.from !== undefined &&
      (match.tagName === "Series.Sequence" || match.tagName === "TransitionSeries.Sequence")
    ) {
      throw new StudioError(
        "unsupported",
        `cannot set \`from\` on <${match.tagName}> (its start frame is computed by its parent series)`,
        422,
      );
    }
    const pairs: [string, number][] = [];
    if (op.from !== undefined) pairs.push(["from", op.from]);
    if (op.durationInFrames !== undefined) pairs.push(["durationInFrames", op.durationInFrames]);
    if (!pairs.length) {
      return { ok: true, file: parsed.file, etag: parsed.etag, previousEtag: parsed.etag, changed: false, text: parsed.src };
    }
    // Apply sequentially on in-memory text so inserting two missing props never collides at the same offset.
    let working = parsed.src;
    for (const [k, v] of pairs) {
      const cur = parseSourceFile(file, working);
      const m = findTarget(cur, op.target.line, op.target.column);
      if (!m) throw new StudioError("target-not-found", `sequence moved while patching ${k}`, 500);
      if (m.syntax === "stage-sequence") {
        const obj = ((m.node.arguments as AstNode[] | undefined) ?? []).find((a) => a.type === "ObjectExpression");
        if (!obj) throw new StudioError("unsupported", "sequence timing is not an inline object literal", 422);
        working = applyEdits(working, [patchObjectProp(obj, working, k, v, cur)]);
      } else {
        working = applyEdits(working, [patchJsxProp(m.node, working, k, v, cur, true)]);
      }
    }
    return finalizePatch(parsed, working, options.dryRun === true);
  } else if (op.op === "setConfig") {
    const cfgObj = findCompositionConfigObject(parsed);
    if (!cfgObj) {
      throw new StudioError("target-not-found", `no defineComposition({...}) call found in ${file}`, 404);
    }
    const pairs = Object.entries(op.config).filter(([, v]) => v !== undefined);
    let working = parsed.src;
    for (const [k, v] of pairs) {
      const cur = parseSourceFile(file, working);
      const obj = findCompositionConfigObject(cur)!;
      working = applyEdits(working, [patchObjectProp(obj, working, k, v, cur)]);
    }
    return finalizePatch(parsed, working, options.dryRun === true);
  } else if (op.op === "addNode") {
    const isJsx = isJsxComposition(parsed);
    const props = op.props ?? {};
    if (op.anchor) {
      const anchor = findTarget(parsed, op.anchor.line, op.anchor.column);
      if (!anchor) {
        throw new StudioError("target-not-found", `anchor not found at ${file}:${op.anchor.line}:${op.anchor.column}`, 404);
      }
      const pos = op.position ?? (anchor.syntax === "stage-sequence" || anchor.syntax === "jsx-sequence" ? "inside" : "after");
      if (isJsx && (anchor.syntax === "jsx" || anchor.syntax === "jsx-sequence")) {
        if (pos === "inside") {
          edits = [insertInsideJsx(anchor.node, parsed.src, (ind) => formatNewNodeSnippet(true, op.kind, props, ind, "stage", op.name))];
        } else {
          const ind = lineIndentAt(parsed.src, anchor.node.start);
          const snippet = formatNewNodeSnippet(true, op.kind, props, ind, "stage", op.name);
          if (pos === "before") {
            let at = anchor.node.start;
            while (at > 0 && (parsed.src[at - 1] === " " || parsed.src[at - 1] === "\t")) at--;
            edits = [{ start: at, end: at, text: `${snippet}\n` }];
          } else {
            edits = [{ start: anchor.node.end, end: anchor.node.end, text: `\n${snippet}` }];
          }
        }
      } else {
        // Stage TS anchor.
        if (pos === "inside" && anchor.syntax === "stage-sequence") {
          const cb = ((anchor.node.arguments as AstNode[] | undefined) ?? [])[1];
          const body = cb && (cb.body as AstNode | undefined);
          if (!cb || body?.type !== "BlockStatement") {
            throw new StudioError("unsupported", "target sequence callback does not have a block body", 422);
          }
          const param = (cb.params as AstNode[] | undefined)?.[0];
          const scopeId = param?.type === "Identifier" && typeof param.name === "string" ? param.name : "s";
          edits = [insertInsideBlock(body, parsed.src, (ind) => formatNewNodeSnippet(false, op.kind, props, ind, scopeId, op.name))];
        } else {
          const stmt = anchor.ancestors
            .toReversed()
            .find((a) => a.type === "VariableDeclaration" || a.type === "ExpressionStatement");
          if (!stmt) throw new StudioError("unsupported", "anchor is not inside a standalone statement", 422);
          const calleeObj = (anchor.node.callee as AstNode).object as AstNode | undefined;
          const scopeId = calleeObj?.type === "Identifier" && typeof calleeObj.name === "string" ? calleeObj.name : "stage";
          const ind = lineIndentAt(parsed.src, stmt.start);
          const snippet = formatNewNodeSnippet(false, op.kind, props, ind, scopeId, op.name);
          if (pos === "before") {
            let at = stmt.start;
            while (at > 0 && (parsed.src[at - 1] === " " || parsed.src[at - 1] === "\t")) at--;
            edits = [{ start: at, end: at, text: `${snippet}\n` }];
          } else {
            edits = [{ start: stmt.end, end: stmt.end, text: `\n${snippet}` }];
          }
        }
      }
    } else if (isJsx) {
      const rootEl = findRootJsxElement(parsed);
      if (!rootEl) throw new StudioError("target-not-found", `no root JSX element found in ${file}`, 404);
      edits = [insertInsideJsx(rootEl, parsed.src, (ind) => formatNewNodeSnippet(true, op.kind, props, ind, "stage", op.name))];
    } else {
      const setup = findSetupBlock(parsed);
      if (!setup) throw new StudioError("target-not-found", `no setup(stage) block found in ${file}`, 404);
      edits = [insertInsideBlock(setup.block, parsed.src, (ind) => formatNewNodeSnippet(false, op.kind, props, ind, setup.stageId, op.name))];
    }
  } else if (op.op === "deleteNode") {
    const match = findTarget(parsed, op.target.line, op.target.column);
    if (!match) {
      throw new StudioError("target-not-found", `no node found at ${file}:${op.target.line}:${op.target.column}`, 404);
    }
    if (match.syntax === "jsx" || match.syntax === "jsx-sequence") {
      edits = [removeLineSpan(parsed.src, match.node.start, match.node.end)];
    } else {
      const parent = match.ancestors[match.ancestors.length - 1];
      const grand = match.ancestors[match.ancestors.length - 2];
      if (parent?.type === "ExpressionStatement") {
        edits = [removeLineSpan(parsed.src, parent.start, parent.end)];
      } else if (parent?.type === "VariableDeclarator" && grand?.type === "VariableDeclaration") {
        const decls = (grand.declarations as AstNode[] | undefined) ?? [];
        if (decls.length !== 1) {
          throw new StudioError("unsupported", "cannot delete a node declared in a multi-variable declaration", 422);
        }
        if (match.variableName) {
          const refs = countIdentifierRefs(parsed.program, match.variableName, grand.start, grand.end);
          if (refs > 0) {
            throw new StudioError(
              "node-referenced",
              `cannot delete ${JSON.stringify(match.variableName)}: it is still referenced ${refs} time(s) in the file`,
              422,
              { variableName: match.variableName, references: refs },
            );
          }
        }
        edits = [removeLineSpan(parsed.src, grand.start, grand.end)];
      } else {
        throw new StudioError("unsupported", "node is embedded inside a larger expression and cannot be safely deleted", 422);
      }
    }
  }

  const next = applyEdits(parsed.src, edits);
  return finalizePatch(parsed, next, options.dryRun === true);
}

export function finalizePatch(parsed: ParsedFile, next: string, dryRun: boolean): PatchResult {
  const verify = parseSync(parsed.file, next, { lang: langOf(parsed.file) });
  if (verify.errors.length) {
    throw new StudioError("syntax-error", `patch produced invalid syntax: ${verify.errors[0]!.message}`, 500);
  }
  const changed = next !== parsed.src;
  if (changed && !dryRun) writeFileSync(parsed.file, next, "utf8");
  return {
    ok: true,
    file: parsed.file,
    etag: etagOf(next),
    previousEtag: parsed.etag,
    changed,
    text: next,
  };
}
