// The panels on tv-ui's headless adapter: what they draw for a scene, and what a key or a press does.
import { flush, type Element } from "solid-js";
import { expect, test } from "vitest";
import { createTestHost, mount, type TestNode } from "@tv-ui/adapter-test";
import { ThemeProvider } from "@tv-ui/component";
import { ApiError } from "../api/client.ts";
import { cell } from "../lib/cell.ts";
import { indexScene } from "../model/scene.ts";
import { FIT, type View } from "../model/view.ts";
import { createScreen } from "../player/screen.ts";
import { DATA, fakeProject, FILE } from "../testing.ts";
import { looks, themeName, themes, type ThemeName } from "../theme.ts";
import { TopBar, type DialogName } from "./Bars.tsx";
import { CodePane } from "./CodePane.tsx";
import { ExportDialog, NewProjectDialog, ProblemsDialog, QuestionDialog, ShortcutsDialog } from "./Dialogs.tsx";
import { Files } from "./Files.tsx";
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
const show = async (ui: () => Element, theme: ThemeName = "dark") => {
  themeName.set(theme);
  const host = createTestHost();
  const m = await mount(() => <ThemeProvider theme={themes[theme]}>{ui()}</ThemeProvider>, host);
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
  expect(labeled(root, FILE).get("label")).toBe(FILE);
  expect(labeled(root, DATA).get("label")).toBe(DATA);
  const editor = labeled(root, `Code of ${FILE}`);
  editor.focus();
  editor.press();
  host.keyDown("x");
  flush();
  expect(p.studio.code.now()!.text).toBe(`${before}x`);
  expect(p.files.get(FILE)).toBe(before);
  expect(labeled(root, FILE).get("label")).toBe(`${FILE} (Unsaved)`);
  expect(labeled(root, "Save").get("disabled")).toBe(false);
  await p.studio.save();
  flush();
  expect(p.files.get(FILE)).toBe(`${before}x`);
  expect(labeled(root, FILE).get("label")).toBe(FILE);
  expect(labeled(root, "Save").get("disabled")).toBe(true);
});

test("code file tabs switch between files, keep dirty indicators per file, and stay clipped without overflowing Save in dark and light themes", async () => {
  for (const mode of ["dark", "light"] as const) {
    const extras = {
      "components/Header.tsx": "export const Header = () => null;",
      "components/Footer.tsx": "export const Footer = () => null;",
      "lib/palette.ts": "export const ink = '#fff';",
      "lib/timing.ts": "export const fps = 30;",
      "styles/tokens.json": '{"gap": 12}',
    };
    const p = fakeProject({ layers: [{ name: "title", x: 100, y: 100, w: 200, h: 100, text: "Hello" }] }, { title: "Demo" }, extras);
    await p.studio.start();
    await p.settle();
    const width = 320;
    const { root } = await show(() => <CodePane studio={p.studio} width={width} height={220} />, mode);

    const sceneTab = labeled(root, FILE);
    const dataTab = labeled(root, DATA);
    const closeScene = labeled(root, `Close ${FILE}`);
    expect(sceneTab.get("cursor")).toBe("pointer");
    expect(dataTab.get("cursor")).toBe("pointer");
    expect(closeScene.get("cursor")).toBe("pointer");
    expect((sceneTab.get("style") as { radius?: number }).radius).toBe(0);
    // Active tab box has surface fill; inactive tab box is clear.
    const tabList = root.children[0]!.children[1]!.children[1]!;
    expect(tabList.children[0]!.get("color")).toBe(themes[mode].colors.surface);
    expect(tabList.children[1]!.get("color")).toBe("#00000000");

    // Edit scene.ts, then switch to data.json: scene.ts keeps its dirty indicator while data.json becomes active.
    p.studio.typed(`${p.files.get(FILE)!}\n// dirty`);
    flush();
    expect(labeled(root, FILE).get("label")).toBe(`${FILE} (Unsaved)`);
    dataTab.click();
    await settle(p);
    expect(p.studio.code.now()!.path).toBe(DATA);
    expect(labeled(root, `Code of ${DATA}`)).toBeTruthy();
    expect(labeled(root, FILE).get("label")).toBe(`${FILE} (Unsaved)`);
    expect(labeled(root, DATA).get("label")).toBe(DATA);
    expect(tabList.children[1]!.get("color")).toBe(themes[mode].colors.surface);

    // Header layout: clipped tab strip sits left of the pinned Save area, never exceeding the pane width.
    const header = root.children[0]!;
    expect(header.get("color")).toBe(looks[mode].canvas);
    const clipStrip = header.children[1]!;
    const actionsBox = header.children[2]!;
    expect(clipStrip.get("clip")).toBe(true);
    const stripW = clipStrip.get("width") as number;
    const actionsX = actionsBox.get("x") as number;
    const actionsW = actionsBox.get("width") as number;
    expect(stripW).toBe(actionsX);
    expect(actionsX + actionsW).toBe(width);

    // Switching to the last file reveals it by scrolling the tab list horizontally inside the clipped strip.
    await p.studio.openFile("styles/tokens.json");
    await settle(p);
    expect(tabList.get("x") as number).toBeLessThan(0);
  }
  themeName.set("dark");
});

test("closing all code tabs shows empty state, and the Files tree panel reopens closed files", async () => {
  const extras = { "components/Title.tsx": "export const Title = () => null;" };
  const p = fakeProject({ layers: [{ name: "title", x: 100, y: 100, w: 200, h: 100, text: "Hello" }] }, { title: "Demo" }, extras);
  await p.studio.start();
  await p.settle();
  const { root: codeRoot } = await show(() => <CodePane studio={p.studio} width={400} height={220} />);
  const { root: filesRoot } = await show(() => <Files studio={p.studio} width={250} height={300} />);

  // Close every open tab via its vector close button.
  labeled(codeRoot, `Close ${FILE}`).click();
  await settle(p);
  expect(p.studio.code.now()!.path).toBe(DATA);
  labeled(codeRoot, `Close ${DATA}`).click();
  await settle(p);
  expect(p.studio.code.now()!.path).toBe("components/Title.tsx");
  labeled(codeRoot, "Close components/Title.tsx").click();
  await settle(p);
  expect(p.studio.openTabs.now()).toEqual([]);
  expect(p.studio.code.now()).toBeNull();
  expect(texts(codeRoot)).toContain("No file open — select a file in Files.");

  // Reopen a nested file from the Files tree panel.
  expect(texts(filesRoot)).toEqual(expect.arrayContaining(["components", "Title.tsx", DATA, FILE]));
  labeled(filesRoot, "Title.tsx").click();
  await settle(p);
  expect(p.studio.openTabs.now()).toEqual(["components/Title.tsx"]);
  expect(p.studio.code.now()!.path).toBe("components/Title.tsx");
  expect(labeled(codeRoot, "Code of components/Title.tsx")).toBeTruthy();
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

test("top bar includes New project button and opens the new-project dialog", async () => {
  const p = await opened();
  const dialogs: DialogName[] = [];
  const { root } = await show(() => <TopBar studio={p.studio} width={1200} open={(d) => dialogs.push(d)} />);
  labeled(root, "New project").click();
  flush();
  expect(dialogs).toEqual(["new-project"]);
});

test("new project dialog validates, creates from template, and displays compile errors on invalid imported code", async () => {
  const p = await opened();
  const closed: boolean[] = [];
  const { roots, host } = await show(() => <NewProjectDialog studio={p.studio} onClose={() => closed.push(true)} />);
  const allNodes = () => [...roots, ...((host as unknown as { overlays?: TestNode[] }).overlays ?? [])];
  const findLabeled = (start: string) => allNodes().map((n) => n.find((x) => String(x.get("label") ?? "").startsWith(start))).find(Boolean)!;
  const allTexts = () => allNodes().flatMap(texts);

  // Type a valid project name and submit in template mode.
  const nameField = findLabeled("Project name");
  nameField.focus();
  nameField.press();
  for (const ch of "demo-card") host.keyDown(ch);
  flush();
  findLabeled("Create project").click();
  await settle(p);
  expect(p.createdRequests[0]).toMatchObject({ name: "demo-card", template: "title", width: 1920, height: 1080, fps: 30, durationInFrames: 150 });
  expect(closed).toEqual([true]);

  // Test Import code tab with a backend compile error: dialog stays open and displays error + line/column.
  const p2 = await opened();
  p2.failCreate(new ApiError("syntax-error", "Unexpected token", 400, { line: 3, column: 7 }));
  const closed2: boolean[] = [];
  const m2 = await show(() => <NewProjectDialog studio={p2.studio} onClose={() => closed2.push(true)} />);
  const nodes2 = () => [...m2.roots, ...((m2.host as unknown as { overlays?: TestNode[] }).overlays ?? [])];
  const find2 = (start: string) => nodes2().map((n) => n.find((x) => String(x.get("label") ?? "").startsWith(start))).find(Boolean)!;
  const texts2 = () => nodes2().flatMap(texts);

  find2("Paste / Import code").click();
  flush();
  const name2 = find2("Project name");
  name2.focus();
  name2.press();
  for (const ch of "ai-bad") m2.host.keyDown(ch);
  const codeField = find2("Composition code");
  codeField.focus();
  codeField.press();
  for (const ch of "bad") m2.host.keyDown(ch);
  flush();
  find2("Import & open").click();
  await settle(p2);
  expect(closed2).toEqual([]);
  expect(texts2()).toEqual(expect.arrayContaining(["Unexpected token", "Line 3, column 7"]));
  void allTexts;
});

test("every studio dialog centers its title and closes when its drag pill is pulled down", async () => {
  const p = await opened();
  const cases: { name: string; title: string; render: (onClose: () => void) => Element }[] = [
    { name: "NewProjectDialog", title: "New project", render: (onClose) => <NewProjectDialog studio={p.studio} onClose={onClose} /> },
    { name: "ExportDialog", title: "Export", render: (onClose) => <ExportDialog studio={p.studio} onClose={onClose} /> },
    { name: "ProblemsDialog", title: "Problems", render: (onClose) => <ProblemsDialog studio={p.studio} onClose={onClose} /> },
    { name: "ShortcutsDialog", title: "Keyboard shortcuts", render: (onClose) => <ShortcutsDialog onClose={onClose} /> },
    {
      name: "QuestionDialog",
      title: "The file changed on disk",
      render: (onClose) => (
        <QuestionDialog
          question={{ kind: "save-conflict", file: "scene.ts", useDisk: () => {}, overwrite: () => {}, cancel: onClose }}
        />
      ),
    },
  ];
  for (const c of cases) {
    let closed = 0;
    const { roots, host } = await show(() => c.render(() => closed++));
    const all = [...roots, ...((host as unknown as { overlays?: TestNode[] }).overlays ?? [])];
    // Title sits inside a centered column (`titleAlign="center"`).
    const titleParent = all.map((n) => n.find((x) => x.children.some((ch) => ch.text === c.title))).find(Boolean);
    expect(titleParent?.get("align"), `${c.name} title container should be centered`).toBe("center");
    // Drag-to-close pill is the 48px-tall strip with label "Close".
    const pill = all.map((n) => n.find((x) => x.get("label") === "Close" && x.get("height") === 48)).find(Boolean);
    expect(pill, `${c.name} should render a drag-to-close pill`).toBeTruthy();
    pill!.pointerDown(100, 24);
    pill!.pointerMove(100, 300);
    pill!.pointerUp(100, 300);
    flush();
    expect(closed, `${c.name} should close when dragged down`).toBe(1);
  }
});

test("code pane file picker lists project files, marks active/dirty state, and reopens a closed file", async () => {
  const p = await opened();
  const { root, roots, host } = await show(() => <CodePane studio={p.studio} width={440} height={240} />);
  const allNodes = () => [...roots, ...((host as unknown as { overlays?: TestNode[] }).overlays ?? [])];
  const findInOverlays = (pred: (x: TestNode) => boolean) => allNodes().map((n) => n.find(pred)).find(Boolean);

  // Make an unsaved edit in data.json, then close its tab so only scene.ts remains open.
  await p.studio.openFile(DATA);
  flush();
  p.studio.typed(p.studio.code.now()!.text + "\n");
  flush();
  p.studio.closeFile(DATA);
  await settle(p);
  expect(p.studio.openTabs.now()).toEqual([FILE]);
  expect(p.studio.code.now()?.path).toBe(FILE);

  // Open the CodePane file-list menu right from the header bar.
  labeled(root, "Open file").click();
  flush();

  const overlayTexts = allNodes().flatMap(texts);
  expect(overlayTexts).toEqual(expect.arrayContaining([FILE, DATA, "Unsaved"]));

  // Choose the closed file (data.json) from the menu -> tab reopens and activates.
  const dataEntry = findInOverlays((x) => String(x.get("label") ?? "").startsWith(DATA));
  expect(dataEntry, "closed file should appear in the CodePane file menu").toBeTruthy();
  dataEntry!.click();
  await settle(p);
  expect(p.studio.openTabs.now()).toEqual([FILE, DATA]);
  expect(p.studio.code.now()?.path).toBe(DATA);
});
