// What the inspector shows of a node: which props, in which groups, how each is edited, and whether
// it can be. A prop written as a value (or read from a JSON file) can be edited; one computed by
// code is shown with its code, and one the frame function animates with a note.
import type { PropBinding, SceneNode } from "../api/types.ts";
import type { Clip, NodeKind } from "./scene.ts";

export type FieldType = "number" | "range" | "text" | "longtext" | "color" | "boolean" | "choice" | "asset";

export interface FieldSpec {
  prop: string;
  /** Its name in the panel, when it is not a prop of a node (an input prop's label). */
  label?: string;
  type: FieldType;
  min?: number;
  max?: number;
  step?: number;
  /** A slider's fine decimals are kept to this many digits. */
  decimals?: number;
  options?: readonly string[];
  /** The value when the source does not set the prop. */
  initial?: unknown;
}

export interface GroupSpec {
  id: "name" | "layout" | "timing" | "text" | "image" | "fill" | "children";
  fields: readonly FieldSpec[];
}

/** A number; `initial` null when leaving it out means "as the content needs" rather than a number. */
const px = (prop: string, initial: number | null = 0, more: Partial<FieldSpec> = {}): FieldSpec => ({ prop, type: "number", step: 1, decimals: 2, ...(initial === null ? {} : { initial }), ...more });

const NAME: GroupSpec = { id: "name", fields: [{ prop: "name", type: "text" }] };
const LAYOUT: GroupSpec = {
  id: "layout",
  fields: [
    px("x"),
    px("y"),
    px("w", null, { min: 0 }),
    px("h", null, { min: 0 }),
    px("scale", 1, { step: 0.01, decimals: 3, min: 0 }),
    px("alpha", 1, { step: 0.01, decimals: 2, min: 0, max: 1 }),
    { prop: "hidden", type: "boolean", initial: false },
    { prop: "clip", type: "boolean", initial: false },
  ],
};
const TEXT: GroupSpec = {
  id: "text",
  fields: [
    { prop: "text", type: "longtext" },
    px("fontSize", null, { min: 1 }),
    { prop: "fontWeight", type: "choice", options: ["400", "500", "600", "700", "800", "900"] },
    { prop: "fontFamily", type: "text" },
    px("lineHeight", null, { min: 0 }),
    px("maxLines", null, { min: 0, decimals: 0 }),
    { prop: "textAlign", type: "choice", options: ["left", "center", "right"], initial: "left" },
    { prop: "color", type: "color" },
  ],
};
const IMAGE: GroupSpec = { id: "image", fields: [{ prop: "src", type: "asset" }, { prop: "fit", type: "choice", options: ["fill", "contain", "cover"], initial: "fill" }] };
const FILL: GroupSpec = {
  id: "fill",
  fields: [
    { prop: "color", type: "color" },
    { prop: "colorEnd", type: "color" },
    { prop: "gradient", type: "choice", options: ["vertical", "horizontal"], initial: "vertical" },
    px("radius", 0, { min: 0 }),
  ],
};
const CHILDREN: GroupSpec = {
  id: "children",
  fields: [
    { prop: "layout", type: "choice", options: ["row", "column"] },
    px("gap", 0),
    { prop: "justify", type: "choice", options: ["start", "center", "end", "between"], initial: "start" },
    { prop: "align", type: "choice", options: ["start", "center", "end"], initial: "start" },
  ],
};
const TIMING: GroupSpec = { id: "timing", fields: [px("from", 0, { decimals: 0 }), px("durationInFrames", null, { min: 1, decimals: 0 })] };

/** The groups of fields for a kind of node. */
export function groupsFor(kind: NodeKind): readonly GroupSpec[] {
  switch (kind) {
    case "sequence":
      return [TIMING];
    case "text":
      return [NAME, TEXT, LAYOUT];
    case "image":
      return [NAME, IMAGE, LAYOUT, { id: "fill", fields: FILL.fields.filter((f) => f.prop === "radius") }];
    case "video":
      return [NAME, LAYOUT, { id: "fill", fields: FILL.fields.filter((f) => f.prop === "radius") }];
    case "cover":
      return [{ id: "fill", fields: FILL.fields.filter((f) => f.prop === "color") }];
    case "group":
      return [NAME, LAYOUT, CHILDREN, FILL];
    case "box":
      return [NAME, LAYOUT, FILL];
  }
}

/** Why a prop cannot be edited here (a key of the `locked.*` strings). */
export type LockReason = "expression" | "frame" | "layout" | "shared" | "noSource" | "broken" | "series";

export interface FieldState {
  spec: FieldSpec;
  /** The value to show: the source's when it is a plain value, else what the frame shows. */
  value: unknown;
  binding: PropBinding | null;
  /** Set when the prop is read-only. */
  locked: LockReason | null;
  /** The value comes from a JSON file. */
  data: boolean;
  /** The frame function changes it on top of the value in the source. */
  animated: boolean;
}

const same = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.01 : String(a) === String(b));

/** A renderer color (`0xrrggbbaa`) as `#rrggbbaa`. */
export const colorOf = (value: number) => `#${(value >>> 0).toString(16).padStart(8, "0")}`;

/** A color as written in a source (`#rgb`, `#rrggbb`, `#rrggbbaa`, or a number) as `#rrggbbaa`; null for anything else. */
export function parseColor(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return colorOf(value);
  if (typeof value !== "string") return null;
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim())?.[1]?.toLowerCase();
  if (!hex) return null;
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
  return `#${full.length === 6 ? `${full}ff` : full}`;
}

/** `#rrggbbaa` written the short way, as people write it: without a full alpha. */
export const shortColor = (color: string) => (/ff$/i.test(color) && color.length === 9 ? color.slice(0, 7) : color);

/** What the frame shows for `prop`. */
export function shownValue(node: SceneNode, spec: FieldSpec): unknown {
  if (spec.prop === "name") return node.meta.name ?? "";
  if (spec.prop === "from") return node.meta.run?.from;
  if (spec.prop === "durationInFrames") return node.meta.run && node.meta.run.end !== null && Number.isFinite(node.meta.run.end) ? node.meta.run.end - node.meta.run.from : undefined;
  const value = (node.props as unknown as Record<string, unknown>)[spec.prop];
  if (spec.type === "color" && typeof value === "number") return value === 0 ? undefined : colorOf(value);
  // 0 for a size or a limit nobody set is the renderer's "as the content needs".
  if (value === 0 && spec.type === "number" && spec.initial === undefined) return undefined;
  return value === null ? undefined : value;
}

/** While the code cannot be read, no layer has a place in it: that is the reason to give, not a helper. */
export const whyLocked = (locked: LockReason | null, broken: boolean): LockReason | null => (broken && locked === "noSource" ? "broken" : locked);

/** The state of one field. `inLayout`: its parent places its children in a line. */
export function fieldState(node: SceneNode, spec: FieldSpec, inLayout: boolean): FieldState {
  const shown = shownValue(node, spec);
  const { source } = node;
  const own = source?.props[spec.prop] ?? (spec.prop === "text" ? source?.props.children : undefined) ?? null;
  const base = { spec, binding: own, data: own?.kind === "data", animated: false };
  if (!source?.syntax) return { ...base, value: shown, locked: "noSource" };
  if (source.tagName === "Series.Sequence" && spec.prop === "from") return { ...base, value: shown, locked: "series" };
  if (own && (own.kind === "expression" || !own.editable)) return { ...base, value: shown, locked: "expression" };
  if (inLayout && (spec.prop === "x" || spec.prop === "y")) return { ...base, value: shown, locked: "layout" };
  if (own) {
    const written = spec.type === "color" ? (parseColor(own.value) ?? own.value) : own.value;
    return { ...base, value: written, locked: null, animated: spec.prop !== "name" && !same(written, shown) };
  }
  // Not in the source, yet not at its default: the frame function sets it.
  if (spec.initial !== undefined && shown !== undefined && !same(spec.initial, shown)) return { ...base, value: shown, locked: "frame" };
  return { ...base, value: shown, locked: null };
}

/** What keeps a node from being dragged along each axis on the preview, null where it is free. */
export function dragLocks(node: SceneNode, inLayout: boolean): { x: LockReason | null; y: LockReason | null } {
  const lock = (prop: string): LockReason | null => {
    const state = fieldState(node, px(prop), inLayout);
    return state.locked ?? (state.animated ? "frame" : null);
  };
  return { x: lock("x"), y: lock("y") };
}

/** What of a clip can be changed on the timeline: `null` is free, else why not. A plain layer has no timing of its own. */
export function clipLocks(clip: Clip): { from: LockReason | "plain" | null; duration: LockReason | "plain" | null } {
  if (clip.audio) {
    const { source } = clip.audio;
    const lock = (prop: string): LockReason | null => (!source ? "noSource" : source.props[prop] && source.props[prop].kind !== "literal" ? "expression" : null);
    return { from: lock("from"), duration: lock("duration") };
  }
  if (clip.kind !== "sequence" || !clip.item) return { from: "plain", duration: "plain" };
  const [from, duration] = TIMING.fields;
  return { from: fieldState(clip.item.node, from!, false).locked, duration: fieldState(clip.item.node, duration!, false).locked };
}

export interface PropWrite {
  /** The data file written, or undefined for the source itself. */
  dataFile?: string;
  dataEtag?: string;
  props: Record<string, unknown>;
}

/** Splits props by the file each is written in: the source, and each data file. */
export function groupWrites(bindings: Record<string, PropBinding>, props: Record<string, unknown>): PropWrite[] {
  const groups = new Map<string, PropWrite>();
  for (const [prop, value] of Object.entries(props)) {
    const binding = bindings[prop];
    const data = binding?.kind === "data" ? binding : undefined;
    const key = data?.dataFile ?? "";
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { ...(data ? { dataFile: data.dataFile, dataEtag: data.dataEtag } : {}), props: {} }));
    group.props[prop] = value;
  }
  return [...groups.values()];
}

/** A number as it is written in the source: no long tails of decimals. */
export const tidy = (n: number, decimals = 2) => Number(n.toFixed(decimals));
