// Small scenes for the unit tests.
import type { PropBinding, Scene, SceneNode } from "../api/types.ts";
import type { NodePropsSnapshot } from "../api/types.ts";

let nextId = 1;
const PROPS: NodePropsSnapshot = {
  x: 0, y: 0, w: 100, h: 50, scale: 1, pivotX: 0.5, pivotY: 0.5, alpha: 1, hidden: false, clip: false, color: 0, colorEnd: 0, gradient: "vertical",
  radius: 0, border: null, shadow: null, src: null, fit: "fill", text: null, fontSize: 32, fontFamily: "sans-serif", fontWeight: 400, lineHeight: 0, maxLines: 0,
  textAlign: "left", layout: null, gap: 0, padding: [0, 0, 0, 0], justify: "start", align: "start",
};

export const literal = (name: string, value: unknown): PropBinding => ({ name, kind: "literal", value, raw: JSON.stringify(value), editable: true, line: 1, column: 1 });
export const expression = (name: string, raw: string): PropBinding => ({ name, kind: "expression", raw, editable: false, line: 1, column: 1 });
export const data = (name: string, value: unknown, dataFile: string): PropBinding => ({ name, kind: "data", value, raw: `data.${name}`, dataFile, dataPath: [name], dataEtag: "d1", editable: true, line: 1, column: 1 });

export function node(name: string, over: Partial<Omit<SceneNode, "props">> & { props?: Partial<NodePropsSnapshot>; bindings?: Record<string, PropBinding>; run?: [number, number] } = {}): SceneNode {
  const { props, bindings, run, meta, ...rest } = over;
  const id = nextId++;
  const all = { ...PROPS, ...props };
  return {
    id,
    parentId: null,
    label: name,
    path: name,
    screenRect: { x: all.x, y: all.y, w: all.w, h: all.h },
    worldAlpha: 1,
    worldScale: 1,
    visible: true,
    props: all,
    meta: { kind: run ? "sequence" : "node", wrap: false, name, ...(run ? { run: { from: run[0], end: run[1] } } : {}), ...meta },
    source: { file: "scene.ts", absFile: "/p/scene.ts", line: 1, column: 1, syntax: run ? "stage-sequence" : "stage-call", props: bindings ?? {} },
    children: [],
    ...rest,
  };
}

export const scene = (nodes: SceneNode[], audioTracks: Scene["audioTracks"] = []): Scene => ({
  frame: 0,
  config: { width: 1920, height: 1080, fps: 30, durationInFrames: 300 },
  nodes,
  audioTracks,
});
