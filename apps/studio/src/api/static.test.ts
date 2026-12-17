import { expect, test } from "vitest";
import type { StaticComposition } from "./manifest.ts";
import { createStaticApi, StaticDoc } from "./static.ts";
import type { NodeSource, PropBinding } from "./types.ts";

const literal = (name: string, value: unknown, raw: string, line: number, column: number): PropBinding => ({ name, kind: "literal", value, raw, editable: true, line, column });

const ts = `const title = stage.node({ x: 160, text: "Hi" });\nconst sub = stage.node({ y: 2 });\n`;
const tsx = `<text fontSize={48} color="#fff" wrap>Hello</text>\n`;
const json = `{\n  "title": "Old"\n}\n`;

const sources: Record<string, NodeSource> = {
  a: { file: "scene.ts", absFile: "/c/scene.ts", line: 1, column: 15, syntax: "stage-call", props: { x: literal("x", 160, "160", 1, 31), text: literal("text", "Hi", '"Hi"', 1, 42) } },
  b: { file: "scene.ts", absFile: "/c/scene.ts", line: 2, column: 13, syntax: "stage-call", props: {} },
  c: {
    file: "scene.tsx",
    absFile: "/c/scene.tsx",
    line: 1,
    column: 1,
    syntax: "jsx",
    props: {
      fontSize: literal("fontSize", 48, "48", 1, 17),
      color: literal("color", "#fff", '"#fff"', 1, 21),
      wrap: literal("wrap", true, "true", 1, 34),
      text: literal("text", "Hello", "Hello", 1, 39),
    },
  },
  d: { file: "scene.ts", absFile: "/c/scene.ts", line: 2, column: 13, syntax: "stage-call", props: { text: { name: "text", kind: "data", value: "Old", raw: "data.title", dataFile: "/c/data.json", dataPath: ["title"], editable: true, line: 2, column: 20 } } },
};
const composition = (): StaticComposition => ({
  id: "0",
  name: "scene.ts",
  entry: "scene.ts",
  data: ["data.json"],
  problems: null,
  files: { "scene.ts": ts, "scene.tsx": tsx, "data.json": json },
  assets: [],
  sources,
  audio: [],
});
const target = (key: string) => ({ file: sources[key]!.file, line: sources[key]!.line, column: sources[key]!.column });

test("an edit is written in the syntax of the old value, or added to the props", () => {
  const doc = new StaticDoc(composition());
  doc.layer = { "scene.ts:1:15": { x: 300, text: "Bye" }, "scene.ts:2:13": { alpha: 0.5 } };
  expect(doc.render("scene.ts")).toBe(`const title = stage.node({ x: 300, text: "Bye" });\nconst sub = stage.node({ alpha: 0.5, y: 2 });\n`);
  doc.layer = { "scene.tsx:1:1": { fontSize: 60, color: "#000", wrap: false, text: "Bye <3" } };
  expect(doc.render("scene.tsx")).toBe(`<text fontSize={60} color="#000" wrap={false}>{"Bye <3"}</text>\n`);
});

test("a prop read from a JSON file is written there", () => {
  const doc = new StaticDoc(composition());
  doc.layer = { "scene.ts:2:13": { text: "New" } };
  expect(doc.render("data.json")).toBe(`{\n  "title": "New"\n}\n`);
  expect(doc.render("scene.ts")).toBe(ts);
});

test("edits, undo and redo agree with the text, and what needs a server says so", async () => {
  const api = createStaticApi("x", async () => ({ compositions: [composition()] }));
  const result = await api.api.patch("0", { op: "setProps", target: target("a"), props: { x: 1 } }, {});
  expect(result).toMatchObject({ file: "scene.ts", changed: true });
  const edited = (await api.api.readFile("0", "scene.ts")).text;
  expect(edited).toContain("x: 1,");
  // Undo writes the text from before; redo the text after.
  await api.api.writeFile("0", "scene.ts", ts, result.etag);
  expect((await api.api.readFile("0", "scene.ts")).text).toBe(ts);
  await api.api.writeFile("0", "scene.ts", edited, result.previousEtag);
  expect((await api.api.readFile("0", "scene.ts")).text).toBe(edited);
  // Code typed by hand, a new layer, a new project, an export: not in the demo.
  await expect(api.api.writeFile("0", "scene.ts", "// typed", "")).rejects.toMatchObject({ code: "demo" });
  await expect(api.api.patch("0", { op: "deleteNode", target: target("a") }, {})).rejects.toMatchObject({ code: "demo" });
  await expect(api.api.createComposition({ name: "new-proj", template: "title" })).rejects.toMatchObject({ code: "demo" });
  await expect(api.api.render("0", { kind: "video" })).rejects.toMatchObject({ code: "demo" });
});

test("keyframe tracks and the lines of a node come through the demo's scene; keyframe writes need the server", async () => {
  const keyframes = [
    {
      prop: "alpha",
      kind: "interpolate" as const,
      line: 3,
      column: 15,
      scope: "composition" as const,
      offset: 0,
      keyframes: [
        { frame: 0, value: 0, frameEditable: true, valueEditable: true },
        { frame: 30, value: 1, frameEditable: true, valueEditable: true },
      ],
      easing: { kind: "out" as const, curve: "cubic" as const },
      wrapped: false,
      editable: true,
    },
  ];
  const withKeys = { ...composition(), sources: { ...sources, a: { ...sources.a!, endLine: 1, keyframes } } };
  const api = createStaticApi("x", async () => ({ compositions: [withKeys] }));
  const snapshot = {
    frame: 0,
    config: { width: 100, height: 100, fps: 30, durationInFrames: 60 },
    audioTracks: [],
    nodes: [{ id: 1, parentId: null, label: "title", path: "title", screenRect: { x: 0, y: 0, w: 1, h: 1 }, worldAlpha: 1, worldScale: 1, visible: true, props: {}, meta: { kind: "node", at: "a" }, children: [] }],
  } as unknown as Parameters<typeof api.api.inspect>[1];
  const scene = await api.api.inspect("0", snapshot);
  expect(scene.nodes[0]!.source).toMatchObject({ endLine: 1, keyframes });
  await expect(api.api.patch("0", { op: "setKeyframe", target: target("a"), prop: "alpha", index: 1, frame: 20 }, {})).rejects.toMatchObject({ code: "demo" });
  await expect(api.api.patch("0", { op: "setEasing", target: target("a"), prop: "alpha", easing: { kind: "linear" } }, {})).rejects.toMatchObject({ code: "demo" });
});
