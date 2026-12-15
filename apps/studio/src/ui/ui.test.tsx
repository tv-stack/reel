// The panels on tv-ui's headless adapter: what they draw for a scene, and what a key or a press does.
import { flush, type Element } from "solid-js";
import { expect, test } from "vitest";
import { createTestHost, mount, type TestNode } from "@tv-ui/adapter-test";
import { ThemeProvider } from "@tv-ui/component";
import { cell } from "../lib/cell.ts";
import { indexScene } from "../model/scene.ts";
import { FIT, type View } from "../model/view.ts";
import { createScreen } from "../player/screen.ts";
import { fakeProject, FILE } from "../testing.ts";
import { themes } from "../theme.ts";
import { CodePane } from "./CodePane.tsx";
import { QuestionDialog } from "./Dialogs.tsx";
import { Inspector } from "./Inspector.tsx";
import { Layers } from "./Layers.tsx";
import { Preview } from "./Preview.tsx";
import { createTimelineView, Timeline } from "./Timeline.tsx";

async function opened() {
  const p = fakeProject({ layers: [{ name: "title", x: 100, y: 100, w: 200, h: 100, text: "Hello" }, { name: "act", run: [30, 90] }] });
  await p.studio.start();
  await p.settle();
  return p;
}
const show = async (ui: () => Element) => {
  const host = createTestHost();
  const m = await mount(() => <ThemeProvider theme={themes.dark}>{ui()}</ThemeProvider>, host);
  return { ...m, host };
};
const texts = (n: TestNode): string[] => [...(typeof n.text === "string" && n.text ? [n.text] : []), ...n.children.flatMap(texts)];
const labeled = (n: TestNode, start: string) => n.find((x) => String(x.get("label") ?? "").startsWith(start))!;
const settle = async (p: Awaited<ReturnType<typeof opened>>) => {
  await p.settle();
  flush();
};

test("layers list the front-most first, and a press selects one everywhere", async () => {
  const p = await opened();
  const { root } = await show(() => <Layers studio={p.studio} width={240} height={300} />);
  const names = texts(root);
  expect(names.indexOf("act")).toBeLessThan(names.indexOf("title"));
  labeled(root, "title").click();
  flush();
  expect(p.studio.selected.now()).toBe("0");
});

test("the inspector edits a literal, and says why an expression is read-only", async () => {
  const p = await opened();
  p.studio.select("0");
  const { root } = await show(() => <Inspector studio={p.studio} width={400} height={900} />);
  expect(texts(root)).toContain("Position and size");
  const x = labeled(root, "X");
  x.focus();
  x.press();
  flush();
  p.studio.setProps("0", { x: 150 }, "X of title");
  await settle(p);
  expect(p.source().layers[0]!.x).toBe(150);
  // Now the code computes x.
  const scene = p.studio.index.now()!;
  scene.all[0]!.node.source!.props.x = { name: "x", kind: "expression", raw: "SAFE_X", editable: false, line: 2, column: 1 };
  p.studio.index.set(indexScene(scene.scene));
  flush();
  expect(texts(root)).toContain("Computed by code");
});

test("a drag on the preview moves the layer once it is let go", async () => {
  const p = await opened();
  const view = cell<View>(FIT);
  const { root } = await show(() => <Preview studio={p.studio} screen={createScreen()} view={view} width={992} height={572} />);
  // 960 x 540 in the pane: half the size, 16 in from its edges.
  root.pointerDown(16 + 100, 16 + 75);
  root.pointerMove(16 + 125, 16 + 85);
  flush();
  expect(p.studio.live.now().get("0")).toEqual({ x: 150, y: 120 });
  expect(p.patches).toHaveLength(0);
  root.pointerUp(16 + 125, 16 + 85);
  await settle(p);
  expect(p.source().layers[0]).toMatchObject({ x: 150, y: 120 });
  expect(p.patches).toHaveLength(1);
});

test("the arrows on the preview nudge the selected layer", async () => {
  const p = await opened();
  p.studio.select("0");
  const { root, host } = await show(() => <Preview studio={p.studio} screen={createScreen()} view={cell<View>(FIT)} width={992} height={572} />);
  root.focus();
  host.keyDown("ArrowRight");
  host.keyDown("ArrowRight", { shift: true });
  p.studio.commit();
  await settle(p);
  expect(p.source().layers[0]!.x).toBe(111);
});

test("the timeline's ruler scrubs, and Alt with an arrow moves the selected clip", async () => {
  const p = await opened();
  const view = createTimelineView();
  const { root, host } = await show(() => <Timeline studio={p.studio} view={view} width={796} height={200} />);
  const lane = view.width.now();
  root.pointerDown(180 + lane / 2, 8);
  root.pointerUp(180 + lane / 2, 8);
  flush();
  expect(p.studio.frame.now()).toBe(150);
  const act = p.studio.index.now()!.all.find((i) => i.node.label === "act")!;
  p.studio.select(act.key);
  flush();
  root.focus();
  host.keyDown("ArrowRight", { alt: true });
  await new Promise((r) => setTimeout(r, 700));
  await settle(p);
  expect(p.source().layers[1]!.run).toEqual([31, 91]);
});

test("the code pane draws the lines in view with their numbers, and typing leaves the disk alone until a save", async () => {
  const p = await opened();
  const { root, host } = await show(() => <CodePane studio={p.studio} width={400} height={200} />);
  const before = p.files.get(FILE)!;
  expect(texts(root)).toContain("1");
  expect(texts(root)).not.toContain("40");
  const editor = labeled(root, `Code of ${FILE}`);
  editor.focus();
  editor.press();
  host.keyDown("x");
  flush();
  expect(p.studio.code.now()!.text).toBe(`${before}x`);
  expect(p.files.get(FILE)).toBe(before);
  expect(texts(root)).toContain("Unsaved");
  await p.studio.save();
  expect(p.files.get(FILE)).toBe(`${before}x`);
});

test("a conflict shows its choices, and Escape overwrites nothing", async () => {
  const done: string[] = [];
  const { roots, host } = await show(() => <QuestionDialog question={{ kind: "save-conflict", file: "scene.ts", useDisk: () => done.push("disk"), overwrite: () => done.push("mine"), cancel: () => done.push("cancel") }} />);
  const all = [...roots, ...(host as unknown as { overlays?: TestNode[] }).overlays ?? []].flatMap(texts);
  expect(all).toEqual(expect.arrayContaining(["Cancel", "Use the file on disk", "Replace it with mine"]));
  host.keyDown("Escape");
  flush();
  expect(done).toEqual(["cancel"]);
});
