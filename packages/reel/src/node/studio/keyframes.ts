// Keyframes in the source, for the studio's timeline and curve editor. A node's animated prop is a
// keyframe track when the code that poses it calls `interpolate(frame, [f0, f1, ...], [v0, v1, ...],
// { easing })`, or `spring({ frame, fps, delay, ... })` (bare, or mapped by `interpolate(spring, [0, 1],
// [a, b])`). This module reads those tracks and patches them in place: a keyframe's frame or value,
// one more or one less, the easing of the call. Every edit is an exact text edit on the call, so the
// rest of the file stays as it was, and the result is parsed again before it is written.
import { lineColOf } from "../sourcemap.ts";
import {
  applyEdits,
  applyPatch,
  evalLiteral,
  findCompositionConfigObject,
  findDynamicAssignments,
  findTarget,
  finalizePatch,
  parseSourceFile,
  patchObjectProp,
  propKeyName,
  rawCode,
  StudioError,
  walkAst,
  type AstNode,
  type ParsedFile,
  type PatchOperation,
  type PatchOptions,
  type PatchResult,
  type SourceTarget,
  type TargetMatch,
  type TextEdit,
} from "./patch.ts";

/** The curves `Easing.in`, `Easing.out` and `Easing.inOut` take that the studio offers. */
export type EasingCurve = "quad" | "cubic" | "sin" | "exp" | "circle";

/** The easing of a track, as the curve editor shows and writes it. */
export type EasingSpec =
  | { kind: "linear" }
  | { kind: "in" | "out" | "inOut"; curve: EasingCurve }
  | { kind: "bezier"; points: [number, number, number, number] }
  | { kind: "spring"; damping?: number; stiffness?: number; mass?: number }
  /** Code the studio does not know how to draw: shown, and replaced only by choosing another. */
  | { kind: "custom"; raw: string };

export interface Keyframe {
  /** In the frames the call counts: add the track's `offset` (and its origin, when `local`). */
  frame: number;
  /** Null when the value is not a number the file says (an object, a call). */
  value: number | null;
  /** The frame is a number literal: it can be dragged. */
  frameEditable: boolean;
  /** The value is a number literal: it can be typed. */
  valueEditable: boolean;
}

/** One animated prop of a node. */
export interface KeyframeTrack {
  prop: string;
  kind: "interpolate" | "spring";
  /** Where the call is (1-based). */
  line: number;
  column: number;
  /** `local`: frames count from the start of the node's sequence; `composition`: from the video's. */
  scope: "local" | "composition";
  /** Frames to add to a keyframe's: `interpolate(frame - 30, ...)` has 30. */
  offset: number;
  keyframes: Keyframe[];
  easing: EasingSpec;
  /** The prop is more than this call (`Math.min(interpolate(...), out)`, `560 + interpolate(...)`). */
  wrapped: boolean;
  /** Keyframes can be added and removed: both ranges are arrays written out. */
  editable: boolean;
  /** A spring's frames from its start until it is within 1% of its rest. */
  settle?: number;
}

/** The patches of keyframes: each names a node (as `setProps` does) and the prop of its track. */
export type KeyframeOperation =
  | { op: "setKeyframe"; target: SourceTarget; prop: string; index: number; frame?: number; value?: number }
  | { op: "addKeyframe"; target: SourceTarget; prop: string; frame: number; value: number }
  | { op: "removeKeyframe"; target: SourceTarget; prop: string; index: number }
  /** `fps` is the video's: a spring written from an `interpolate` needs it. */
  | { op: "setEasing"; target: SourceTarget; prop: string; easing: EasingSpec; fps?: number };

const KEYFRAME_OPS = new Set(["setKeyframe", "addKeyframe", "removeKeyframe", "setEasing"]);

export function isKeyframeOperation(op: { op: string }): op is KeyframeOperation {
  return KEYFRAME_OPS.has(op.op);
}

/** Every patch the studio sends: keyframe patches here, the rest in patch.ts. */
export function applyStudioPatch(
  op: PatchOperation | KeyframeOperation,
  options: PatchOptions = {},
): PatchResult {
  return isKeyframeOperation(op) ? applyKeyframePatch(op, options) : applyPatch(op, options);
}

// ---- Reading ----

const CURVES = new Set<string>(["quad", "cubic", "sin", "exp", "circle"]);
const EASE = [0.25, 0.1, 0.25, 1] as [number, number, number, number];

function strip(node: AstNode | undefined): AstNode | undefined {
  let n = node;
  while (n && (n.type === "ParenthesizedExpression" || n.type === "TSAsExpression" || n.type === "TSNonNullExpression" || n.type === "TSSatisfiesExpression")) n = n.expression as AstNode;
  return n;
}

const args = (call: AstNode) => (call.arguments as AstNode[] | undefined) ?? [];
const calleeName = (node: AstNode | undefined): string | null => {
  const n = strip(node);
  if (n?.type !== "CallExpression") return null;
  const callee = n.callee as AstNode;
  if (callee.type === "Identifier") return callee.name as string;
  if (callee.type === "MemberExpression" && !callee.computed) return ((callee.property as { name?: string }).name ?? null);
  return null;
};
const isCall = (node: AstNode | undefined, name: string) => calleeName(node) === name;
const isFunction = (n: AstNode) => n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression" || n.type === "FunctionDeclaration";

function objectProps(obj: AstNode | undefined): Map<string, AstNode> {
  const out = new Map<string, AstNode>();
  if (obj?.type !== "ObjectExpression") return out;
  for (const p of (obj.properties as AstNode[] | undefined) ?? []) {
    if (p.type !== "Property" || p.computed) continue;
    const key = propKeyName(p.key as AstNode);
    if (key !== null) out.set(key, p);
  }
  return out;
}

/** The number an expression comes to with the file's constants, or null. */
function evalNumber(node: AstNode | undefined, env: ReadonlyMap<string, number>): number | null {
  const n = strip(node);
  if (!n) return null;
  if (n.type === "Literal") return typeof n.value === "number" ? n.value : null;
  if (n.type === "Identifier") return env.get(n.name as string) ?? null;
  if (n.type === "UnaryExpression" && (n.operator === "-" || n.operator === "+")) {
    const v = evalNumber(n.argument as AstNode, env);
    return v === null ? null : n.operator === "-" ? -v : v;
  }
  if (n.type === "BinaryExpression") {
    const a = evalNumber(n.left as AstNode, env);
    const b = evalNumber(n.right as AstNode, env);
    if (a === null || b === null) return null;
    switch (n.operator) {
      case "+": return a + b;
      case "-": return a - b;
      case "*": return a * b;
      case "/": return b === 0 ? null : a / b;
      default: return null;
    }
  }
  // `seconds(2, fps)` from the core: whole frames.
  if (isCall(n, "seconds")) {
    const [s, f] = args(n).map((a) => evalNumber(a, env));
    return s === undefined || f === undefined || s === null || f === null ? null : Math.round(s * f);
  }
  return null;
}

const isNumberLiteral = (node: AstNode | undefined) => {
  const r = evalLiteral(node);
  return r.ok && typeof r.value === "number";
};

/** The file's number constants at the top level, and the composition's size, length and speed. */
function constantsOf(parsed: ParsedFile): Map<string, number> {
  const env = new Map<string, number>();
  for (const stmt of (parsed.program.body as AstNode[] | undefined) ?? []) {
    const decl = stmt.type === "ExportNamedDeclaration" ? (stmt.declaration as AstNode | null) : stmt;
    if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") continue;
    for (const d of (decl.declarations as AstNode[] | undefined) ?? []) {
      const id = d.id as AstNode;
      if (id.type !== "Identifier") continue;
      const v = evalNumber(d.init as AstNode, env);
      if (v !== null) env.set(id.name as string, v);
    }
  }
  for (const [key, p] of objectProps(findCompositionConfigObject(parsed) ?? undefined)) {
    if (key !== "fps" && key !== "durationInFrames" && key !== "width" && key !== "height") continue;
    const v = evalNumber(p.value as AstNode, env);
    // `const { fps, durationInFrames } = stage.config` (or `useVideoConfig()`) names the config's.
    if (v !== null && !env.has(key)) env.set(key, v);
  }
  return env;
}

/** The ancestors of `target` in the program, outermost first. */
function pathTo(program: AstNode, target: AstNode): AstNode[] {
  let found: AstNode[] = [];
  walkAst(program, (n, ancestors) => {
    if (n === target) found = [...ancestors];
  });
  return found;
}

type Binding = { kind: "param"; fn: AstNode; depth: number } | { kind: "var"; init: AstNode | undefined } | null;

/** Where `name` is declared, seen from a place with these ancestors: a function's parameter or a variable. */
function bindingOf(name: string, ancestors: readonly AstNode[], program: AstNode): Binding {
  const declaredIn = (scope: AstNode): Binding => {
    let found: Binding = null;
    walkAst(scope, (n) => {
      if (found || n.type !== "VariableDeclarator") return;
      const id = n.id as AstNode;
      if (id.type === "Identifier" && id.name === name) found = { kind: "var", init: n.init as AstNode | undefined };
      else if (id.type === "ObjectPattern") {
        for (const p of (id.properties as AstNode[] | undefined) ?? []) {
          const v = p.value as AstNode | undefined;
          if (p.type === "Property" && v?.type === "Identifier" && v.name === name) found = { kind: "var", init: undefined };
        }
      }
    });
    return found;
  };
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i]!;
    if (!isFunction(a)) continue;
    for (const p of (a.params as AstNode[] | undefined) ?? []) if (p.type === "Identifier" && p.name === name) return { kind: "param", fn: a, depth: i };
    const own = declaredIn(a.body as AstNode);
    if (own) return own;
  }
  return declaredIn(program);
}

interface FrameInput {
  offset: number;
  scope: "local" | "composition";
  /** The frame's own expression, without the offset: what a new spring's `frame` is. */
  base: AstNode;
}

/** What a call counts frames in: `frame`, `local`, `frame()`, `useCurrentFrame()`, with `- 30` or `+ 30`. */
function frameInputOf(node: AstNode | undefined, ancestors: readonly AstNode[], parsed: ParsedFile, env: ReadonlyMap<string, number>, jsx: boolean): FrameInput | null {
  const n = strip(node);
  if (!n) return null;
  if (n.type === "BinaryExpression" && (n.operator === "-" || n.operator === "+")) {
    const by = evalNumber(n.right as AstNode, env);
    const inner = by === null ? null : frameInputOf(n.left as AstNode, ancestors, parsed, env, jsx);
    return inner && by !== null ? { ...inner, offset: inner.offset + (n.operator === "-" ? by : -by) } : null;
  }
  let name: string | null = null;
  if (n.type === "Identifier") name = n.name as string;
  else if (n.type === "CallExpression" && !args(n).length && (n.callee as AstNode).type === "Identifier") name = (n.callee as { name: string }).name;
  if (!name) return null;
  if (name === "useCurrentFrame") return { offset: 0, scope: "local", base: n };
  const binding = bindingOf(name, ancestors, parsed.program);
  if (binding?.kind === "param") {
    // A sequence's pose counts from the sequence's start: its function is inside a `.sequence(` call.
    const inSequence = ancestors.slice(0, binding.depth).some((a) => isCall(a, "sequence"));
    return { offset: 0, scope: jsx || inSequence ? "local" : "composition", base: n };
  }
  if (binding?.kind === "var" && isCall(binding.init, "useCurrentFrame")) return { offset: 0, scope: "local", base: n };
  if (binding?.kind === "var" && binding.init && !/frame/i.test(name)) return null;
  return /frame|local/i.test(name) ? { offset: 0, scope: jsx ? "local" : "composition", base: n } : null;
}

/** The `spring({...})` call an expression is, or names (`enter`, `enter()` of `const enter = () => spring(...)`). */
function springOf(node: AstNode | undefined, ancestors: readonly AstNode[], program: AstNode): AstNode | null {
  const n = strip(node);
  if (!n) return null;
  if (isCall(n, "spring")) return n;
  let name: string | null = null;
  if (n.type === "Identifier") name = n.name as string;
  else if (n.type === "CallExpression" && !args(n).length && (n.callee as AstNode).type === "Identifier") name = (n.callee as { name: string }).name;
  if (!name) return null;
  const binding = bindingOf(name, ancestors, program);
  if (binding?.kind !== "var") return null;
  const init = strip(binding.init);
  if (isCall(init, "spring")) return init!;
  if (init?.type === "ArrowFunctionExpression" && isCall(init.body as AstNode, "spring")) return strip(init.body as AstNode)!;
  return null;
}

/** The easing an `interpolate` options argument gives. */
function readEasing(options: AstNode | undefined, src: string): EasingSpec {
  const o = strip(options);
  if (!o) return { kind: "linear" };
  if (o.type !== "ObjectExpression") return { kind: "custom", raw: src.slice(o.start, o.end) };
  const prop = objectProps(o).get("easing");
  if (!prop) return { kind: "linear" };
  return parseEasing(prop.value as AstNode, src);
}

/** `Easing.linear`, `Easing.cubic`, `Easing.out(Easing.quad)`, `Easing.bezier(a, b, c, d)`, `Easing.ease`. */
export function parseEasing(node: AstNode, src: string): EasingSpec {
  const n = strip(node)!;
  const custom: EasingSpec = { kind: "custom", raw: src.slice(n.start, n.end) };
  const member = (x: AstNode | undefined): string | null => {
    const m = strip(x);
    if (m?.type !== "MemberExpression" || m.computed) return null;
    const obj = m.object as AstNode;
    return obj.type === "Identifier" && obj.name === "Easing" ? ((m.property as { name?: string }).name ?? null) : null;
  };
  const plain = member(n);
  if (plain === "linear") return { kind: "linear" };
  if (plain === "ease") return { kind: "bezier", points: [...EASE] };
  if (plain && CURVES.has(plain)) return { kind: "in", curve: plain as EasingCurve };
  if (n.type !== "CallExpression") return custom;
  const fn = member(n.callee as AstNode);
  const list = args(n);
  if (fn === "bezier" && list.length === 4) {
    const points = list.map((a) => evalLiteral(a));
    if (points.every((p) => p.ok && typeof p.value === "number")) return { kind: "bezier", points: points.map((p) => (p as { value: number }).value) as [number, number, number, number] };
    return custom;
  }
  if ((fn === "in" || fn === "out" || fn === "inOut") && list.length === 1) {
    const inner = member(list[0]);
    if (inner && CURVES.has(inner)) return { kind: fn, curve: inner as EasingCurve };
  }
  return custom;
}

/** The distance a spring still has to go, from 1 at its start (the core's closed form). */
function springLeft(t: number, mass: number, stiffness: number, damping: number): number {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return Math.exp(-w0 * t) * (1 + w0 * t);
  const s = w0 * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * w0 + s;
  const r2 = -zeta * w0 - s;
  return (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
}

/** Frames until a spring stays within 1% of its rest (at most 10 seconds). */
export function springSettle(fps: number, mass = 1, stiffness = 100, damping = 10): number {
  if (!(fps > 0) || !(mass > 0) || !(stiffness > 0) || !(damping >= 0)) return 1;
  const limit = Math.round(fps * 10);
  let last = 0;
  for (let f = 0; f <= limit; f++) if (Math.abs(springLeft(f / fps, mass, stiffness, damping)) >= 0.01) last = f;
  return Math.max(1, last + 1);
}

/** A track and the parts of the source it is made of. */
interface Located {
  track: KeyframeTrack;
  /** The `interpolate` call, when there is one. */
  call: AstNode | null;
  inRange: AstNode | null;
  outRange: AstNode | null;
  options: AstNode | undefined;
  spring: { call: AstNode; obj: AstNode; props: Map<string, AstNode>; fps: number } | null;
  frame: FrameInput;
}

/** The track an expression that poses `prop` makes, or null when it is no keyframe animation. */
function locate(prop: string, expr: AstNode, parsed: ParsedFile, env: ReadonlyMap<string, number>, jsx: boolean): Located | null {
  let core = strip(expr)!;
  // `bg.alpha = out` with `const out = interpolate(...)`: the call it names (shared by every prop that uses it).
  if (core.type === "Identifier") {
    const binding = bindingOf(core.name as string, pathTo(parsed.program, core), parsed.program);
    const init = binding?.kind === "var" ? strip(binding.init) : undefined;
    if (init && (isCall(init, "interpolate") || isCall(init, "spring"))) core = init;
  }
  const hit: { call: AstNode | null } = { call: null };
  if (isCall(core, "interpolate") || isCall(core, "spring")) hit.call = core;
  else {
    // The first `interpolate` (or `spring`) in the expression, outside functions it defines.
    const skip: AstNode[] = [];
    walkAst(core, (n, anc) => {
      if (hit.call || anc.some((a) => skip.includes(a))) return;
      if (isFunction(n)) skip.push(n);
      else if (isCall(n, "interpolate")) hit.call = n;
    });
    if (!hit.call)
      walkAst(core, (n) => {
        if (!hit.call && isCall(n, "spring")) hit.call = n;
      });
  }
  if (!hit.call) return null;
  const found: AstNode = hit.call;
  const ancestors = pathTo(parsed.program, found);
  const pos = lineColOf(parsed.lineStarts, found.start);
  const wrapped = found !== core;
  const base = { prop, line: pos.line, column: pos.column, wrapped };

  const springTrack = (springCall: AstNode, outRange: AstNode | null, interp: AstNode | null): Located | null => {
    const obj = strip(args(springCall)[0]);
    if (obj?.type !== "ObjectExpression") return null;
    const props = objectProps(obj);
    const springAnc = pathTo(parsed.program, springCall);
    const frame = frameInputOf(props.get("frame")?.value as AstNode | undefined, springAnc, parsed, env, jsx);
    const fps = props.has("fps") ? evalNumber(props.get("fps")!.value as AstNode, env) : null;
    const delayNode = props.get("delay")?.value as AstNode | undefined;
    const delay = delayNode ? evalNumber(delayNode, env) : 0;
    if (!frame || fps === null || delay === null) return null;
    const config = objectProps(props.get("config")?.value as AstNode | undefined);
    const num = (key: string) => {
      const v = config.get(key)?.value as AstNode | undefined;
      const r = v ? evalLiteral(v) : null;
      return r?.ok && typeof r.value === "number" ? r.value : undefined;
    };
    const damping = num("damping");
    const stiffness = num("stiffness");
    const mass = num("mass");
    const settle = springSettle(fps, mass, stiffness, damping);
    let ends: { value: number | null; editable: boolean }[];
    if (outRange) {
      const els = (outRange.elements as (AstNode | null)[]).map((e) => e!);
      ends = [els[0]!, els[els.length - 1]!].map((e) => ({ value: evalNumber(e, env), editable: isNumberLiteral(e) }));
    } else {
      ends = (["from", "to"] as const).map((key, i) => {
        const v = props.get(key)?.value as AstNode | undefined;
        return v ? { value: evalNumber(v, env), editable: isNumberLiteral(v) } : { value: i, editable: true };
      });
    }
    const delayEditable = !delayNode || isNumberLiteral(delayNode);
    return {
      track: {
        ...base,
        kind: "spring",
        scope: frame.scope,
        offset: frame.offset,
        keyframes: [
          { frame: delay, value: ends[0]!.value, frameEditable: delayEditable, valueEditable: ends[0]!.editable },
          { frame: delay + settle, value: ends[1]!.value, frameEditable: false, valueEditable: ends[1]!.editable },
        ],
        easing: { kind: "spring", ...(damping !== undefined ? { damping } : {}), ...(stiffness !== undefined ? { stiffness } : {}), ...(mass !== undefined ? { mass } : {}) },
        editable: false,
        settle,
      },
      call: interp,
      inRange: null,
      outRange,
      options: interp ? args(interp)[3] : undefined,
      spring: { call: springCall, obj, props, fps },
      frame,
    };
  };

  if (isCall(found, "spring")) return springTrack(found, null, null);

  const [input, inRange, outRange, options] = args(found).map(strip);
  if (!input || !inRange || !outRange) return null;
  const isList = (n: AstNode) => n.type === "ArrayExpression" && (n.elements as (AstNode | null)[]).every((e) => e && e.type !== "SpreadElement");
  const springCall = springOf(input, ancestors, parsed.program);
  if (springCall) {
    // `interpolate(spring, [0, 1], [a, b])`: the spring's own start and rest are the keyframes.
    const unit = isList(inRange) && (inRange.elements as AstNode[]).map((e) => evalNumber(e, env)).join() === "0,1";
    if (!unit || !isList(outRange) || (outRange.elements as AstNode[]).length !== 2) return null;
    return springTrack(springCall, outRange, found);
  }
  const frame = frameInputOf(input, ancestors, parsed, env, jsx);
  if (!frame || !isList(inRange)) return null;
  const inEls = inRange.elements as AstNode[];
  const frames = inEls.map((e) => evalNumber(e, env));
  if (frames.length < 2 || frames.some((f) => f === null)) return null;
  const outEls = isList(outRange) && (outRange.elements as AstNode[]).length === inEls.length ? (outRange.elements as AstNode[]) : null;
  return {
    track: {
      ...base,
      kind: "interpolate",
      scope: frame.scope,
      offset: frame.offset,
      keyframes: inEls.map((e, i) => ({
        frame: frames[i]!,
        value: outEls ? evalNumber(outEls[i], env) : null,
        frameEditable: isNumberLiteral(e),
        valueEditable: outEls ? isNumberLiteral(outEls[i]) : false,
      })),
      easing: readEasing(options, parsed.src),
      editable: outEls !== null,
    },
    call: found,
    inRange,
    outRange: outEls ? outRange : null,
    options,
    spring: null,
    frame,
  };
}

/** The expression that poses each prop of a node: `node.prop = ...` in its scope, or a JSX attribute. */
function poseExpressions(match: TargetMatch): Map<string, AstNode> {
  if (match.syntax === "stage-call" || match.syntax === "stage-sequence") return findDynamicAssignments(match);
  const out = new Map<string, AstNode>();
  const opening = match.node.openingElement as AstNode;
  for (const attr of (opening.attributes as AstNode[] | undefined) ?? []) {
    if (attr.type !== "JSXAttribute") continue;
    const name = attr.name as AstNode;
    const value = attr.value as AstNode | null;
    if (name.type === "JSXIdentifier" && value?.type === "JSXExpressionContainer") out.set(name.name as string, value.expression as AstNode);
  }
  return out;
}

function locateAll(parsed: ParsedFile, match: TargetMatch): Located[] {
  const env = constantsOf(parsed);
  const jsx = match.syntax === "jsx" || match.syntax === "jsx-sequence";
  const out: Located[] = [];
  for (const [prop, expr] of poseExpressions(match)) {
    const found = locate(prop, expr, parsed, env, jsx);
    if (found) out.push(found);
  }
  return out;
}

/** The keyframe tracks of the node at 1-based `line:column` (an empty list when it has none). */
export function inspectKeyframes(parsed: ParsedFile, line: number, column: number): KeyframeTrack[] {
  const match = findTarget(parsed, line, column);
  return match ? locateAll(parsed, match).map((l) => l.track) : [];
}

// ---- Writing ----

const formatNumber = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

/** The code of an easing (none for linear). */
export function easingCode(easing: EasingSpec): string | null {
  switch (easing.kind) {
    case "linear":
      return null;
    case "bezier":
      return `Easing.bezier(${easing.points.map(formatNumber).join(", ")})`;
    case "in":
    case "out":
    case "inOut":
      return `Easing.${easing.kind}(Easing.${easing.curve})`;
    default:
      return null;
  }
}

/** An edit that imports `name` from `@js-stack/reel`, or null when the file has it already. */
function importEdit(parsed: ParsedFile, name: string): TextEdit | null {
  const body = (parsed.program.body as AstNode[] | undefined) ?? [];
  const imports = body.filter((s) => s.type === "ImportDeclaration");
  for (const imp of imports) for (const sp of (imp.specifiers as AstNode[] | undefined) ?? []) if ((sp.local as { name?: string }).name === name) return null;
  const core = imports.find((imp) => (imp.source as { value?: string }).value === "@js-stack/reel" && ((imp.specifiers as AstNode[]) ?? []).some((sp) => sp.type === "ImportSpecifier"));
  if (core) {
    const last = (core.specifiers as AstNode[]).findLast((sp) => sp.type === "ImportSpecifier")!;
    return { start: last.end, end: last.end, text: `, ${name}` };
  }
  const after = imports.at(-1);
  if (after) return { start: after.end, end: after.end, text: `\nimport { ${name} } from "@js-stack/reel";` };
  return { start: 0, end: 0, text: `import { ${name} } from "@js-stack/reel";\n` };
}

/** Removes element `i` of an array and the comma between it and its neighbor. */
function removeElement(els: readonly AstNode[], i: number): TextEdit {
  return i < els.length - 1 ? { start: els[i]!.start, end: els[i + 1]!.start, text: "" } : { start: els[i - 1]!.end, end: els[i]!.end, text: "" };
}

/** Puts `text` in an array so it becomes element `i`. */
function insertElement(els: readonly AstNode[], i: number, text: string): TextEdit {
  return i < els.length ? { start: els[i]!.start, end: els[i]!.start, text: `${text}, ` } : { start: els[i - 1]!.end, end: els[i - 1]!.end, text: `, ${text}` };
}

const protectedValue = (what: string) => new StudioError("expression-protected", `${what} is computed by an expression and cannot be changed here`, 422);

function assertOrder(frames: readonly number[]): void {
  for (let i = 1; i < frames.length; i++) {
    if (!(frames[i]! > frames[i - 1]!)) throw new StudioError("unsupported", `keyframes must stay in order, one frame apart at least (${frames.join(", ")})`, 422);
  }
}

/** The edits of the options argument of an `interpolate` call so its easing is `code` (null: linear). */
function optionsEdits(call: AstNode, options: AstNode | undefined, code: string | null, parsed: ParsedFile): TextEdit[] {
  const list = args(call);
  const o = strip(options);
  if (!o) return code ? [{ start: list[2]!.end, end: list[2]!.end, text: `, { easing: ${code} }` }] : [];
  if (o.type !== "ObjectExpression") throw protectedValue("the options of this interpolate");
  const props = objectProps(o);
  const existing = props.get("easing");
  if (code === null) {
    if (!existing) return [];
    // Only the easing: the whole argument goes.
    if (props.size === 1 && (o.properties as AstNode[]).length === 1) return [{ start: list[2]!.end, end: list[3]!.end, text: "" }];
    const all = o.properties as AstNode[];
    const i = all.indexOf(existing);
    return [removeElement(all, i)];
  }
  if (existing) {
    const v = existing.value as AstNode;
    return existing.shorthand ? [{ start: existing.start, end: existing.end, text: `easing: ${code}` }] : [{ start: v.start, end: v.end, text: code }];
  }
  return [patchObjectProp(o, parsed.src, "easing", rawCode(code), parsed)];
}

/** Writes `value` at a prop of a spring's options, or at one of the ends of the `interpolate` around it. */
function springEndEdit(l: Located, index: 0 | 1, value: number, parsed: ParsedFile): TextEdit {
  if (l.outRange) {
    const els = l.outRange.elements as AstNode[];
    const el = index === 0 ? els[0]! : els[els.length - 1]!;
    if (!isNumberLiteral(el)) throw protectedValue("this value");
    return { start: el.start, end: el.end, text: formatNumber(value) };
  }
  const key = index === 0 ? "from" : "to";
  const existing = l.spring!.props.get(key);
  if (existing && !isNumberLiteral(existing.value as AstNode)) throw protectedValue(`the spring's ${key}`);
  return patchObjectProp(l.spring!.obj, parsed.src, key, value, parsed);
}

function keyframeEdits(op: KeyframeOperation, l: Located, parsed: ParsedFile): TextEdit[] {
  const { track } = l;
  const frames = track.keyframes.map((k) => k.frame);
  if (op.op === "setKeyframe") {
    const kf = track.keyframes[op.index];
    if (!kf) throw new StudioError("target-not-found", `no keyframe ${op.index} on ${op.prop}`, 404);
    const edits: TextEdit[] = [];
    if (op.frame !== undefined && Math.round(op.frame) !== kf.frame) {
      const at = Math.round(op.frame);
      if (!kf.frameEditable) throw protectedValue("this keyframe's frame");
      if (l.spring) {
        if (op.index !== 0) throw new StudioError("unsupported", "a spring's end follows its start and its stiffness: move its start", 422);
        if (at < 0) throw new StudioError("unsupported", "a spring cannot start before frame 0 of its count", 422);
        edits.push(patchObjectProp(l.spring.obj, parsed.src, "delay", at, parsed));
      } else {
        const next = frames.with(op.index, at);
        assertOrder(next);
        const el = (l.inRange!.elements as AstNode[])[op.index]!;
        edits.push({ start: el.start, end: el.end, text: formatNumber(at) });
      }
    }
    if (op.value !== undefined && op.value !== kf.value) {
      if (!Number.isFinite(op.value)) throw new StudioError("unsupported", "a keyframe's value is a number", 422);
      if (l.spring) edits.push(springEndEdit(l, op.index === 0 ? 0 : 1, op.value, parsed));
      else {
        if (!kf.valueEditable || !l.outRange) throw protectedValue("this keyframe's value");
        const el = (l.outRange.elements as AstNode[])[op.index]!;
        edits.push({ start: el.start, end: el.end, text: formatNumber(op.value) });
      }
    }
    return edits;
  }
  if (op.op === "addKeyframe") {
    if (l.spring || !track.editable || !l.inRange || !l.outRange) throw new StudioError("unsupported", "keyframes can be added to an interpolate with both ranges written out: pick an easing other than spring first", 422);
    const at = Math.round(op.frame);
    if (!Number.isFinite(op.value)) throw new StudioError("unsupported", "a keyframe's value is a number", 422);
    if (frames.includes(at)) throw new StudioError("unsupported", `there is a keyframe at frame ${at} already`, 422);
    const i = frames.findIndex((f) => f > at);
    const index = i < 0 ? frames.length : i;
    return [insertElement(l.inRange.elements as AstNode[], index, formatNumber(at)), insertElement(l.outRange.elements as AstNode[], index, formatNumber(op.value))];
  }
  if (op.op === "removeKeyframe") {
    if (l.spring || !track.editable || !l.inRange || !l.outRange) throw new StudioError("unsupported", "a spring has its two keyframes always", 422);
    if (frames.length <= 2) throw new StudioError("unsupported", "an interpolate needs two keyframes at least", 422);
    if (!track.keyframes[op.index]) throw new StudioError("target-not-found", `no keyframe ${op.index} on ${op.prop}`, 404);
    return [removeElement(l.inRange.elements as AstNode[], op.index), removeElement(l.outRange.elements as AstNode[], op.index)];
  }
  return easingEdits(op, l, parsed);
}

function easingEdits(op: Extract<KeyframeOperation, { op: "setEasing" }>, l: Located, parsed: ParsedFile): TextEdit[] {
  const { easing } = op;
  if (easing.kind === "custom") throw new StudioError("unsupported", "pick a preset, a Bézier curve or a spring", 422);
  if (easing.kind === "bezier" && !easing.points.every((p) => Number.isFinite(p))) throw new StudioError("unsupported", "a Bézier curve has four numbers", 422);
  if ((easing.kind === "in" || easing.kind === "out" || easing.kind === "inOut") && !CURVES.has(easing.curve)) throw new StudioError("unsupported", `unknown curve ${String(easing.curve)}`, 422);
  const edits: TextEdit[] = [];
  const { track } = l;
  const values = track.keyframes.map((k) => k.value);

  if (easing.kind === "spring") {
    const config = Object.fromEntries((["damping", "stiffness", "mass"] as const).flatMap((k) => (easing[k] !== undefined ? [[k, easing[k]]] : [])));
    for (const v of Object.values(config)) if (!(typeof v === "number" && Number.isFinite(v) && v >= 0)) throw new StudioError("unsupported", "a spring's damping, stiffness and mass are numbers, 0 or more", 422);
    if (l.spring) {
      // Spring to spring: its config.
      const existing = l.spring.props.get("config");
      const cfg = strip(existing?.value as AstNode | undefined);
      if (existing && cfg?.type !== "ObjectExpression") throw protectedValue("the spring's config");
      if (!cfg) return Object.keys(config).length ? [patchObjectProp(l.spring.obj, parsed.src, "config", config, parsed)] : [];
      let working = parsed.src;
      // Each key on the text so far: two inserts in one object would collide.
      for (const [k, v] of Object.entries(config)) {
        const cur = parseSourceFile(parsed.file, working);
        const obj = findAt(cur, cfg.start);
        if (!obj) throw new StudioError("target-not-found", "the spring's config moved while patching", 500);
        working = applyEdits(working, [patchObjectProp(obj, working, k, v, cur)]);
      }
      return [{ start: 0, end: parsed.src.length, text: working }];
    }
    // An interpolate becomes a spring from its first keyframe to its last.
    if (track.keyframes.length !== 2) throw new StudioError("unsupported", "a spring goes from one value to another: remove the keyframes between the first and the last first", 422);
    const fps = op.fps;
    if (!(typeof fps === "number" && fps > 0)) throw new StudioError("unsupported", "the video's fps is needed to write a spring", 422);
    const outEls = (l.outRange?.elements as AstNode[] | undefined) ?? null;
    if (!outEls) throw protectedValue("the values of this interpolate");
    const inEls = l.inRange!.elements as AstNode[];
    const delay = parsed.src.slice(inEls[0]!.start, inEls[0]!.end);
    const input = parsed.src.slice(args(l.call!)[0]!.start, args(l.call!)[0]!.end);
    const frameProp = input === "frame" ? "frame" : `frame: ${input}`;
    const cfgText = Object.keys(config).length ? `, config: { ${Object.entries(config).map(([k, v]) => `${k}: ${formatNumber(v)}`).join(", ")} }` : "";
    const delayText = delay === "0" ? "" : `, delay: ${delay}`;
    const rest = keepOptions(l.options, parsed);
    const ends = `[${parsed.src.slice(outEls[0]!.start, outEls[0]!.end)}, ${parsed.src.slice(outEls[1]!.start, outEls[1]!.end)}]`;
    edits.push({ start: l.call!.start, end: l.call!.end, text: `interpolate(spring({ ${frameProp}, fps: ${formatNumber(fps)}${delayText}${cfgText} }), [0, 1], ${ends}${rest})` });
    const imp = importEdit(parsed, "spring");
    if (imp) edits.push(imp);
    return edits;
  }

  const code = easingCode(easing);
  if (!l.spring) {
    edits.push(...optionsEdits(l.call!, l.options, code, parsed));
  } else {
    // A spring becomes an interpolate over the frames it took to settle, from the same values.
    const s = l.spring;
    const start = track.keyframes[0]!.frame;
    const end = track.keyframes[1]!.frame;
    const frameNode = s.props.get("frame")!.value as AstNode;
    const frame = parsed.src.slice(frameNode.start, frameNode.end);
    let from: string;
    let to: string;
    if (l.outRange) {
      const els = l.outRange.elements as AstNode[];
      from = parsed.src.slice(els[0]!.start, els[0]!.end);
      to = parsed.src.slice(els[1]!.start, els[1]!.end);
    } else {
      const text = (key: string, fallback: string) => {
        const p = s.props.get(key)?.value as AstNode | undefined;
        return p ? parsed.src.slice(p.start, p.end) : fallback;
      };
      from = text("from", "0");
      to = text("to", "1");
    }
    void values;
    const rest = l.call ? keepOptions(l.options, parsed) : "";
    const opts = code ? (rest ? `${rest.slice(0, -2)}, easing: ${code} }` : `, { easing: ${code} }`) : rest;
    const text = `interpolate(${frame}, [${formatNumber(start)}, ${formatNumber(end)}], [${from}, ${to}]${opts})`;
    const replaced = l.call ?? s.call;
    edits.push({ start: replaced.start, end: replaced.end, text });
    const imp = importEdit(parsed, "interpolate");
    if (imp) edits.push(imp);
  }
  if (code) {
    const imp = importEdit(parsed, "Easing");
    if (imp) edits.push(imp);
  }
  return edits;
}

/** The options of an `interpolate` other than its easing, as `, { ... }` (empty when none). */
function keepOptions(options: AstNode | undefined, parsed: ParsedFile): string {
  const o = strip(options);
  if (!o) return "";
  if (o.type !== "ObjectExpression") return `, ${parsed.src.slice(o.start, o.end)}`;
  const kept = ((o.properties as AstNode[]) ?? []).filter((p) => !(p.type === "Property" && propKeyName(p.key as AstNode) === "easing"));
  return kept.length ? `, { ${kept.map((p) => parsed.src.slice(p.start, p.end)).join(", ")} }` : "";
}

/** The object expression that starts at `start`. */
function findAt(parsed: ParsedFile, start: number): AstNode | null {
  let found: AstNode | null = null;
  walkAst(parsed.program, (n) => {
    if (!found && n.type === "ObjectExpression" && n.start === start) found = n;
  });
  return found;
}

/** Applies a keyframe patch to the node's file. */
export function applyKeyframePatch(op: KeyframeOperation, options: PatchOptions = {}): PatchResult {
  const parsed = parseSourceFile(op.target.file);
  if (options.expectedEtag && options.expectedEtag !== parsed.etag) {
    throw new StudioError("etag-mismatch", `file changed on disk (expected ${options.expectedEtag}, found ${parsed.etag})`, 409, { currentEtag: parsed.etag, expectedEtag: options.expectedEtag });
  }
  const match = findTarget(parsed, op.target.line, op.target.column);
  if (!match) throw new StudioError("target-not-found", `no node found at ${parsed.file}:${op.target.line}:${op.target.column}`, 404);
  const located = locateAll(parsed, match).find((l) => l.track.prop === op.prop);
  if (!located) throw new StudioError("target-not-found", `${op.prop} has no keyframes (an interpolate or a spring) on this node`, 404);
  const edits = keyframeEdits(op, located, parsed);
  // One edit may be the whole text (a spring's config, patched key by key).
  const whole = edits.find((e) => e.start === 0 && e.end === parsed.src.length && edits.length === 1);
  const next = whole ? whole.text : applyEdits(parsed.src, edits);
  return finalizePatch(parsed, next, options.dryRun === true);
}
