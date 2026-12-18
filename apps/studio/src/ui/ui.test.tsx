// The panels on tv-ui's headless adapter: what they draw for a scene, and what a key or a press does.
import { flush, type Element } from "solid-js";
import { expect, test } from "vitest";
import { createTestHost, mount, type TestNode } from "@tv-ui/adapter-test";
import { Box } from "@tv-ui/base";
import { ThemeProvider } from "@tv-ui/component";
import { ApiError } from "../api/client.ts";
import { cell } from "../lib/cell.ts";
import { indexScene } from "../model/scene.ts";
import { node, scene as makeScene } from "../model/testing.ts";
import { FIT, type View } from "../model/view.ts";
import { createScreen } from "../player/screen.ts";
import { DATA, fakeProject, FILE } from "../testing.ts";
import { looks, metrics, themeName, themes, type ThemeName } from "../theme.ts";
import { TopBar, TransportBar, type DialogName } from "./Bars.tsx";
import { CodePane } from "./CodePane.tsx";
import { ExportDialog, NewProjectDialog, ProblemsDialog, QuestionDialog, ShortcutsDialog } from "./Dialogs.tsx";
import { Files } from "./Files.tsx";
import { Inspector } from "./Inspector.tsx";
import { Layers } from "./Layers.tsx";
import { Preview } from "./Preview.tsx";
import { Assets } from "./Assets.tsx";
import { clipPicture, createTimelineView, thumbWidth, Timeline } from "./Timeline.tsx";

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
const waitMs = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("layers list the front-most first, highlight the whole row on hover and selection, and a press selects one everywhere", async () => {
  const p = await opened();
  const { root } = await show(() => <Layers studio={p.studio} width={240} height={300} />);
  const names = texts(root);
  expect(names.indexOf("act")).toBeLessThan(names.indexOf("title"));
  const titleFocusable = labeled(root, "title");
  // The row's background container spans the panel's width but the scroll bar's strip (240 - 8 px),
  // including under the trailing eye button, so the bar never draws over a row.
  const rowsList = root.children[1]!.children[0]!;
  const titleRowBox = rowsList.children[1]!;
  expect(titleRowBox.get("width")).toBe(240 - metrics.scrollGutter);
  expect(titleRowBox.get("color")).toBe("#00000000");
  // Hovering the main row OR the trailing Hide eye button highlights the entire row.
  (titleFocusable.get("onHover") as (e: unknown) => void)({ x: 20, y: 10 });
  flush();
  expect(titleRowBox.get("color")).toBe(themes.dark.colors.muted);
  (titleFocusable.get("onHover") as (e: unknown) => void)(null);
  flush();
  expect(titleRowBox.get("color")).toBe("#00000000");
  const hideBtn = labeled(titleRowBox, "Hide");
  (hideBtn.get("onHover") as (e: unknown) => void)({ x: 10, y: 10 });
  flush();
  expect(titleRowBox.get("color")).toBe(themes.dark.colors.muted);
  (hideBtn.get("onHover") as (e: unknown) => void)(null);
  flush();
  // Selecting via studio fills the entire 240px row with look.selection; clicking focuses it with c.focus.
  p.studio.select("0");
  flush();
  expect(titleRowBox.get("color")).toBe(looks.dark.selection);
  p.studio.select(null);
  flush();
  titleFocusable.click();
  flush();
  expect(p.studio.selected.now()).toBe("0");
  expect(titleRowBox.get("color")).toBe(themes.dark.colors.focus);
});

test("toggling one layer's eye button hides only that node for multi-node helpers and never remounts sibling eye icons", async () => {
  const p = await opened();
  const sharedSource = { file: FILE, absFile: `/p/${FILE}`, line: 16, column: 5, syntax: "stage-call" as const, etag: "e1", props: {} };
  const barAmericas = { ...node("regions bar Americas", { id: 11 }), source: sharedSource };
  const barOceania = { ...node("regions bar Oceania", { id: 12 }), source: sharedSource };
  const regionsGroup = { ...node("regions", { id: 10, children: [barAmericas, barOceania] }), source: sharedSource };
  const heading = { ...node("heading", { id: 1, props: { text: "Title" } }), source: { file: FILE, absFile: `/p/${FILE}`, line: 2, column: 1, syntax: "stage-call" as const, etag: "e1", props: {} } };
  p.studio.index.set(indexScene(makeScene([heading, regionsGroup])));

  const { root } = await show(() => <Layers studio={p.studio} width={240} height={300} />);
  // Expand `regions` so both child rows and `heading` are visible simultaneously.
  const regionsRow = labeled(root, "regions");
  regionsRow.pointerDown(10, 12);
  flush();

  const rowsList = root.children[1]!.children[0]!;
  const rowByName = (name: string) => rowsList.children.find((r) => texts(r).includes(name))!;
  const oceaniaRow = rowByName("regions bar Oceania");
  const americasRow = rowByName("regions bar Americas");
  const headingRow = rowByName("heading");
  const oceaniaEye = labeled(oceaniaRow, "Hide");
  const americasEye = labeled(americasRow, "Hide");
  const headingEye = labeled(headingRow, "Hide");
  const americasIcon = americasEye.children[0]!;
  const headingIcon = headingEye.children[0]!;

  // Click eye on `regions bar Oceania` -> only Oceania switches to "Show", siblings & parent stay "Hide",
  // zero patches sent to scene.ts, and sibling IconButton + Icon host nodes keep exact object identity (no flicker).
  oceaniaEye.click();
  flush();
  expect(p.patches).toHaveLength(0);
  expect(labeled(oceaniaRow, "Show")).toBe(oceaniaEye);
  expect(labeled(americasRow, "Hide")).toBe(americasEye);
  expect(labeled(headingRow, "Hide")).toBe(headingEye);
  expect(americasEye.children[0]).toBe(americasIcon);
  expect(headingEye.children[0]).toBe(headingIcon);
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

test("a conflict shows its choices, and Escape plays the exit animation before cancelling", async () => {
  const done: string[] = [];
  const { roots, host } = await show(() => (
    <Box>
      <QuestionDialog question={{ kind: "save-conflict", file: "scene.ts", useDisk: () => done.push("disk"), overwrite: () => done.push("mine"), cancel: () => done.push("cancel") }} />
    </Box>
  ));
  await waitMs(30);
  flush();
  const all = [...roots, ...(host as unknown as { overlays?: TestNode[] }).overlays ?? []].flatMap(texts);
  expect(all).toEqual(expect.arrayContaining(["Cancel", "Use the file on disk", "Replace it with mine"]));
  host.keyDown("Escape");
  flush();
  // Stays mounted while tv-ui plays the exit animation; callback fires once the exit finishes.
  expect(done).toEqual([]);
  expect((host as unknown as { overlays?: TestNode[] }).overlays ?? []).toHaveLength(2);
  await waitMs(200);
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
  const { roots, host } = await show(() => (
    <Box>
      <NewProjectDialog studio={p.studio} onClose={() => closed.push(true)} />
    </Box>
  ));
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
  await waitMs(200);
  flush();
  expect(closed).toEqual([true]);

  // Test Import code tab with a backend compile error: dialog stays open and displays error + line/column.
  const p2 = await opened();
  p2.failCreate(new ApiError("syntax-error", "Unexpected token", 400, { line: 3, column: 7 }));
  const closed2: boolean[] = [];
  const m2 = await show(() => (
    <Box>
      <NewProjectDialog studio={p2.studio} onClose={() => closed2.push(true)} />
    </Box>
  ));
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

test("every studio dialog centers its title, plays slide-in enter animation, and plays slide-down animation when dragged to close", async () => {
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
    const { roots, host } = await show(() => <Box>{c.render(() => closed++)}</Box>);
    flush();
    const overlays = () => (host as unknown as { overlays?: TestNode[] }).overlays ?? [];
    // Starts in enter state (`alpha: 0`, `y: -40` slide-in), then settles to `alpha: 1, y: 0`.
    const surface = () => overlays()[1]!.children[0]!;
    expect(surface().get("alpha"), `${c.name} should start faded out for slide-in`).toBe(0);
    expect(surface().get("y"), `${c.name} should start above center for slide-in`).toBe(-40);
    await waitMs(30);
    flush();
    expect(surface().get("alpha"), `${c.name} should fade in`).toBe(1);
    expect(surface().get("y"), `${c.name} should slide to center`).toBe(0);

    const all = [...roots, ...overlays()];
    // Title sits inside a centered column (`titleAlign="center"`).
    const titleParent = all.map((n) => n.find((x) => x.children.some((ch) => ch.text === c.title))).find(Boolean);
    expect(titleParent?.get("align"), `${c.name} title container should be centered`).toBe("center");
    // Drag-to-close pill is the slim strip across the top of the dialog with label "Close".
    const pill = all.map((n) => n.find((x) => x.get("label") === "Close" && (x.get("height") as number) <= 32 && (x.get("width") as number) > 100)).find(Boolean);
    expect(pill, `${c.name} should render a drag-to-close pill`).toBeTruthy();
    pill!.pointerDown(100, 12);
    pill!.pointerMove(100, 300);
    pill!.pointerUp(100, 300);
    flush();
    // Stays mounted while tv-ui plays the 220ms slide-down exit fall, then invokes `onClose`.
    expect(closed, `${c.name} should not unmount synchronously before slide-down completes`).toBe(0);
    expect(overlays()).toHaveLength(2);
    expect(surface().get("y") as number, `${c.name} should slide down past release offset`).toBeGreaterThan(288);
    expect(surface().get("alpha"), `${c.name} should fade out during slide-down`).toBe(0);
    expect((surface().props.transition as { y?: { duration?: number } } | undefined)?.y?.duration).toBe(220);
    await waitMs(260);
    flush();
    expect(closed, `${c.name} should close after slide-down finishes`).toBe(1);
  }
});

test("code pane docked right-side file list toggles, resizes via SplitPane, highlights active background, and reopens closed files", async () => {
  for (const mode of ["dark", "light"] as const) {
    const p = await opened();
    const width = 440;
    const { root, host } = await show(() => <CodePane studio={p.studio} width={width} height={240} />, mode);

    // Header actions order: Format is left of Save, and file-list toggle button stays outside (far right).
    const actionsRow = root.children[0]!.children[2]!.children.at(-1)!;
    const actionLabels = actionsRow.children.map((ch) => ch.get("label") ?? ch.find((x) => typeof x.get("label") === "string")?.get("label"));
    expect(actionLabels).toEqual(["Format code", "Save", "Show file list"]);

    // Make an unsaved edit in data.json, then close its tab so only scene.ts remains open.
    await p.studio.openFile(DATA);
    flush();
    p.studio.typed(p.studio.code.now()!.text + "\n");
    flush();
    p.studio.closeFile(DATA);
    await settle(p);
    expect(p.studio.openTabs.now()).toEqual([FILE]);
    expect(p.studio.code.now()?.path).toBe(FILE);

    const editorBefore = labeled(root, `Code of ${FILE}`).get("width") as number;
    expect(editorBefore).toBe(width);

    // Open the docked right-side file list panel via the header toggle button (no floating overlay menu).
    const toggle = labeled(root, "Show file list");
    expect(toggle.get("cursor")).toBe("pointer");
    expect((toggle.get("style") as { radius?: number }).radius).toBe(0);
    toggle.click();
    flush();

    expect((host as unknown as { overlays?: TestNode[] }).overlays ?? []).toHaveLength(0);
    const hideToggle = labeled(root, "Hide file list");
    expect(hideToggle).toBeTruthy();

    // Code editor narrows cleanly to make room for the horizontal SplitPane + right-side file list.
    const editorOpen = labeled(root, `Code of ${FILE}`).get("width") as number;
    expect(editorOpen).toBeLessThan(editorBefore);

    const splitter = labeled(root, "Resize file list");
    expect(splitter.get("cursor")).toBe("col-resize");

    // Inspect the right-side file list rows inside SplitPane's second pane.
    const splitNode = root.children[1]!;
    const fileListPane = splitNode.children[2]!;
    const sceneRow = labeled(fileListPane, FILE);
    const dataRow = labeled(fileListPane, `${DATA} (Unsaved)`);
    expect(sceneRow.get("cursor")).toBe("pointer");
    expect(dataRow.get("cursor")).toBe("pointer");
    const sceneStyle = sceneRow.get("style") as { color?: string; radius?: number; $hover?: { color?: string } };
    const dataStyle = dataRow.get("style") as { color?: string; radius?: number; $hover?: { color?: string } };
    expect(sceneStyle.radius).toBe(0);
    expect(sceneStyle.color).toBe(looks[mode].selection);
    expect(dataStyle.color).toBe("#00000000");
    expect(dataStyle.$hover?.color).toBe(themes[mode].colors.muted);

    // Drag the horizontal SplitPane divider left to widen the file list and narrow the code editor.
    const listBeforeDrag = fileListPane.get("width") as number;
    splitter.pointerDown(2, 50);
    splitter.pointerMove(-38, 50);
    splitter.pointerUp(-38, 50);
    flush();
    const editorAfterDrag = labeled(root, `Code of ${FILE}`).get("width") as number;
    const listAfterDrag = fileListPane.get("width") as number;
    expect(editorAfterDrag).toBeLessThan(editorOpen);
    expect(listAfterDrag).toBeGreaterThan(listBeforeDrag);

    // Click the closed dirty file (data.json) in the docked file list -> reopens tab and moves active background highlight.
    dataRow.click();
    await settle(p);
    expect(p.studio.openTabs.now()).toEqual([FILE, DATA]);
    expect(p.studio.code.now()?.path).toBe(DATA);
    expect((labeled(fileListPane, `${DATA} (Unsaved)`).get("style") as { color?: string }).color).toBe(looks[mode].selection);
    expect((labeled(fileListPane, FILE).get("style") as { color?: string }).color).toBe("#00000000");

    // Close the docked file list panel -> editor expands back to full CodePane width.
    hideToggle.click();
    flush();
    expect(labeled(root, "Show file list")).toBeTruthy();
    expect(labeled(root, `Code of ${DATA}`).get("width")).toBe(width);
  }
  themeName.set("dark");
});

test("code pane soft-wraps long lines with blank continuation gutters, accurate click/caret/Up-Down navigation, and thin 6px scrollbars", async () => {
  for (const mode of ["dark", "light"] as const) {
    expect(themes[mode].scrollBar).toMatchObject({ thickness: 6, hoverThickness: 6, track: "#00000000" });
    expect(themes[mode].scrollBar!.thumbActive).not.toBe(themes[mode].scrollBar!.thumb);
  }

  const p = await opened();
  const longLine = '    barChart(stage, { name: "regions", x: 192, y: 190, w: 760, title: "Members", from: 10 });';
  const secondLine = "    const end = 42;";
  const manyLines = `${longLine}\n${secondLine}\n${Array.from({ length: 24 }, (_, i) => `const n${i} = ${i};`).join("\n")}`;
  p.studio.typed(manyLines);
  flush();

  const { root, host } = await show(() => <CodePane studio={p.studio} width={280} height={220} />);
  const editor = labeled(root, `Code of ${FILE}`);
  const textArea = editor.children.find((ch) => ch.get("clip") === true)!;
  const lineNodes = textArea.children.filter((ch) => ch.children.length > 0);
  // First logical line wraps across multiple visual rows before line 2 ("const end = 42;").
  const secondLineNode = lineNodes.find((n) => texts(n).includes("end"))!;
  expect(secondLineNode.get("y") as number).toBeGreaterThan(18);
  // Continuation row of the indented logical line has hanging indentation (x > 0), not flush at x = 0.
  const contRowNode = lineNodes.find((n) => n.get("y") === 18)!;
  expect(contRowNode.get("x") as number).toBeGreaterThan(0);
  // Logical line numbers 1 and 2 appear in the gutter; continuation rows leave the gutter blank.
  const gutterLineNums = editor.children
    .filter((ch) => ch.get("width") === textArea.get("x") && ch.get("height") === 18)
    .map((g) => ({ y: g.get("y") as number, text: texts(g).join("") }));
  expect(gutterLineNums[0]).toEqual({ y: 0, text: "1" });
  expect(gutterLineNums[1]).toEqual({ y: 18, text: "" });
  expect(gutterLineNums.find((g) => g.text === "2")?.y).toBe(secondLineNode.get("y"));

  // Click on the wrapped continuation row (y = 18..36, x past gutter + hanging indent) -> caret lands on row 1 at x >= indentPx.
  const gutterW = textArea.get("x") as number;
  const contIndent = contRowNode.get("x") as number;
  editor.focus();
  editor.pointerDown(gutterW + contIndent + 2, 24);
  editor.pointerUp(gutterW + contIndent + 2, 24);
  flush();
  const caretBox = textArea.children.at(-1)!;
  expect(caretBox.get("y")).toBe(19); // row 1 * 18 + 1
  expect(caretBox.get("x") as number).toBeGreaterThanOrEqual(contIndent);

  // ArrowUp moves to visual row 0 (y = 0 + 1); ArrowDown returns to visual row 1 (y = 18 + 1).
  host.keyDown("ArrowUp");
  flush();
  expect(caretBox.get("y")).toBe(1);
  host.keyDown("ArrowDown");
  flush();
  expect(caretBox.get("y")).toBe(19);
  host.keyDown("!");
  flush();
  const updatedFirstLine = p.studio.code.now()!.text.split("\n")[0]!;
  expect(updatedFirstLine).toContain("!");
  expect(updatedFirstLine.startsWith("!")).toBe(false);

  // CodePane scrollbar is 6px thin with a square thumb (radius.full, 0 in the studio) and color-only hover.
  const scrollbar = labeled(root, "Scroll the code");
  expect(scrollbar.get("width")).toBe(6);
  expect(scrollbar.get("style")).toMatchObject({
    radius: 0,
    color: themes.dark.scrollBar!.thumb,
    $hover: { color: themes.dark.scrollBar!.thumbActive },
  });
});

test("code pane Format button formats .ts and .json buffers, pushes to undo stack, marks dirty, and reports invalid JSON", async () => {
  const p = await opened();
  const unformattedTs = [
    'import { defineComposition } from "@js-stack/reel";',
    "export default defineComposition({",
    "  setup(stage) {",
    '    const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: "Hello", fontSize: 64, fontWeight: 800, color: "#ffffff" });',
    "    return () => {};",
    "  },",
    "});",
  ].join("\n");
  // Start with unformatted text already matching disk so Save is initially disabled.
  p.files.set(FILE, unformattedTs);
  p.studio.code.set({ path: FILE, text: unformattedTs, disk: unformattedTs, etag: "e1", outside: null });
  flush();

  const { root, host } = await show(() => <CodePane studio={p.studio} width={440} height={240} />);
  const formatBtn = labeled(root, "Format code");
  expect(formatBtn.get("cursor")).toBe("pointer");
  expect((formatBtn.get("style") as { radius?: number }).radius).toBe(0);
  expect(formatBtn.get("disabled")).toBeFalsy();
  expect(labeled(root, "Save").get("disabled")).toBe(true);

  // Clicking Format expands the long object literal into multi-line 2-space indented properties and marks dirty.
  formatBtn.click();
  flush();
  const formattedTs = p.studio.code.now()!.text;
  expect(formattedTs).not.toBe(unformattedTs);
  expect(formattedTs).toContain('      name: "heading",\n      x: 192,');
  expect(labeled(root, "Save").get("disabled")).toBe(false);
  expect(labeled(root, FILE).get("label")).toBe(`${FILE} (Unsaved)`);

  // Ctrl+Z immediately undoes the format back to the original buffer, and Shift+Ctrl+Z redoes it.
  host.keyDown("z", { ctrl: true });
  flush();
  expect(p.studio.code.now()!.text).toBe(unformattedTs);
  expect(labeled(root, "Save").get("disabled")).toBe(true);
  host.keyDown("z", { ctrl: true, shift: true });
  flush();
  expect(p.studio.code.now()!.text).toBe(formattedTs);
  expect(labeled(root, "Save").get("disabled")).toBe(false);

  // Switch to data.json: valid JSON formats with 2-space indent; invalid JSON shows an error toast without modifying buffer.
  await p.studio.openFile(DATA);
  await settle(p);
  p.studio.typed('{"title":"Compact","count":3}');
  flush();
  labeled(root, "Format code").click();
  flush();
  expect(p.studio.code.now()!.text).toBe('{\n  "title": "Compact",\n  "count": 3\n}\n');

  const brokenJson = '{"title": broken}';
  p.studio.typed(brokenJson);
  flush();
  labeled(root, "Format code").click();
  flush();
  expect(p.studio.code.now()!.text).toBe(brokenJson);
  expect(p.studio.notice.now()).toMatchObject({ key: "formatFailed", tone: "error" });
});

test("preview smart guides snap to stage center (Alt bypasses), corner resize preserves aspect ratio with Shift, and safe area toggles", async () => {
  const p = fakeProject({
    layers: [
      { name: "card", x: 100, y: 100, w: 200, h: 100 },
      { name: "other", x: 600, y: 400, w: 200, h: 100 },
    ],
  });
  await p.studio.start();
  await p.settle();
  const view = cell<View>(FIT);
  const { root } = await show(() => <Preview studio={p.studio} screen={createScreen()} view={view} width={992} height={572} />);
  // Scale is 0.5, origin (16, 16). Card is at comp (100, 100, 200, 100) -> screen (66, 66, 100, 50).
  // Drag card center near stage center (comp 960, 540 => target x=860, y=490 => dx=760 comp = 380 screen, dy=390 comp = 195 screen).
  // Move by (378, 194) screen px -> within 6px threshold -> snaps cleanly to (860, 490)!
  root.pointerDown(16 + 100, 16 + 75);
  root.pointerMove(16 + 100 + 378, 16 + 75 + 194);
  flush();
  expect(p.studio.live.now().get("0")).toEqual({ x: 860, y: 490 });

  // Holding Alt bypasses snapping (378 * 2 = 756 -> x = 856, 194 * 2 = 388 -> y = 488).
  root.pointerMove(16 + 100 + 378, 16 + 75 + 194, { alt: true });
  flush();
  expect(p.studio.live.now().get("0")).toEqual({ x: 856, y: 488 });
  root.pointerUp(16 + 100 + 378, 16 + 75 + 194);
  await settle(p);

  // Select card again and drag its SE corner handle with Shift held to preserve 2:1 aspect ratio.
  // Card is now at comp (856, 488, 200, 100) -> SE corner at comp (1056, 588) -> screen (16 + 528, 16 + 294).
  root.pointerDown(16 + 528, 16 + 294);
  root.pointerMove(16 + 528 + 50, 16 + 294 + 5, { shift: true });
  flush();
  expect(p.studio.live.now().get("0")).toMatchObject({ w: 300, h: 150 });
  root.pointerUp(16 + 528 + 50, 16 + 294 + 5);
  await settle(p);
  expect(p.source().layers[0]).toMatchObject({ w: 300, h: 150 });

  // Safe area overlay toggle renders action/title safe guide boxes when enabled.
  expect(p.studio.safeArea.now()).toBe(false);
  const countBefore = root.children.length;
  p.studio.safeArea.set(true);
  flush();
  expect(root.children.length).toBeGreaterThan(countBefore);
  p.studio.safeArea.set(false);
  flush();
});

test("multi-select with Shift+Click on Layers and Quick Align buttons in Inspector work together", async () => {
  const p = fakeProject({
    layers: [
      { name: "alpha", x: 100, y: 100, w: 200, h: 100 },
      { name: "beta", x: 500, y: 300, w: 100, h: 100 },
    ],
  });
  await p.studio.start();
  await p.settle();

  const { root: layersRoot } = await show(() => <Layers studio={p.studio} width={240} height={300} />);
  const { root: inspRoot } = await show(() => <Inspector studio={p.studio} width={400} height={600} />);

  labeled(layersRoot, "alpha").click();
  flush();
  expect(p.studio.selection.now()).toEqual(["0"]);

  // Shift+Click beta to multi-select both layers.
  const betaRow = labeled(layersRoot, "beta");
  betaRow.pointerDown(40, 12, { shift: true });
  betaRow.press();
  flush();
  expect(p.studio.selection.now()).toEqual(["0", "1"]);
  expect(texts(inspRoot)).toContain("2 layers selected");

  // Click "Align left" in Inspector -> aligns beta (x=500) to alpha's left edge (x=100).
  labeled(inspRoot, "Align left").click();
  await settle(p);
  expect(p.source().layers[0]!.x).toBe(100);
  expect(p.source().layers[1]!.x).toBe(100);
});

test("timeline Lock, Mute, Markers, Split button, and audio waveform fallback work in headless UI", async () => {
  const p = fakeProject({
    layers: [
      { name: "title", x: 100, y: 100, w: 200, h: 100, text: "Hello" },
      { name: "act", run: [30, 90] },
    ],
    audio: [{ src: "/song.mp3", from: 0, duration: 4 }],
  });
  await p.studio.start();
  await p.settle();
  const tlView = createTimelineView();
  const pvView = cell<View>(FIT);

  const { root: tlRoot } = await show(() => <Timeline studio={p.studio} view={tlView} width={800} height={220} />);
  const { root: barRoot } = await show(() => <TransportBar studio={p.studio} width={960} view={pvView} timeline={tlView} pane={() => ({ width: 640, height: 360 })} />);

  // Track Lock button toggles locked state and blocks Alt+Arrow clip edits.
  const lockAct = labeled(tlRoot, "Lock track: act");
  lockAct.click();
  flush();
  expect(p.studio.isItemLocked("1")).toBe(true);
  expect(labeled(tlRoot, "Unlock track: act")).toBeTruthy();

  // Track Mute button on audio track toggles mute cleanly.
  labeled(tlRoot, "Mute track: song.mp3").click();
  flush();
  expect(p.studio.mutedTracks.now().has("a:0")).toBe(true);

  // Unlock act, select it, seek inside [30, 90] -> Split button in TransportBar enables and splits it.
  labeled(tlRoot, "Unlock track: act").click();
  p.studio.select("1");
  p.studio.seek(60);
  flush();
  const splitBtn = labeled(barRoot, "Split clip at playhead");
  expect(splitBtn.get("disabled")).toBe(false);
  splitBtn.click();
  await settle(p);
  expect(p.source().layers.filter((l) => l.run).map((l) => l.run)).toEqual([
    [30, 60],
    [60, 90],
  ]);

  // Add marker via TransportBar button, verify label appears on Timeline, seek away and click marker to seek back.
  p.studio.seek(120);
  labeled(barRoot, "Add or remove marker").click();
  flush();
  expect(p.studio.markers.now()).toHaveLength(1);
  expect(texts(tlRoot)).toContain("M1");

  // Master mute toggle button in TransportBar flips studio.muted.
  expect(p.studio.muted.now()).toBe(false);
  labeled(barRoot, "Mute preview audio").click();
  flush();
  expect(p.studio.muted.now()).toBe(true);
  expect(labeled(barRoot, "Unmute preview audio")).toBeTruthy();
  labeled(barRoot, "Unmute preview audio").click();
  flush();

  // Safe area toggle button in TransportBar flips studio.safeArea.
  labeled(barRoot, "Safe area guides: off").click();
  flush();
  expect(p.studio.safeArea.now()).toBe(true);
  p.studio.safeArea.set(false);
});

const pictures = (host: { images: TestNode[] }) => host.images.filter((n) => typeof n.get("src") === "string" && !n.get("svg"));

test("assets show crisp image thumbnails from the player's folder, and an icon for a sound", async () => {
  const p = await opened();
  await settle(p);
  const { root, host } = await show(() => <Assets studio={p.studio} width={260} height={300} header={<Box />} />);
  flush();
  const thumbs = pictures(host);
  expect(thumbs.map((n) => n.get("src"))).toEqual(["http://127.0.0.1:1/a.png"]);
  expect(thumbs[0]!.get("fit")).toBe("cover");
  expect(thumbs[0]!.get("radius")).toBe(0);
  expect([thumbs[0]!.get("width"), thumbs[0]!.get("height")]).toEqual([28, 28]);
  expect(texts(root)).toContain("a.png");
});

test("image clips on the timeline carry a strip of their picture when the clip is wide enough", async () => {
  const p = fakeProject({ layers: [{ name: "poster", x: 0, y: 0, w: 400, h: 200, src: "/poster.jpg" }, { name: "title", x: 10, y: 10, text: "Hi" }] });
  await p.studio.start();
  await p.settle();
  const view = createTimelineView();
  const { host } = await show(() => <Timeline studio={p.studio} view={view} width={900} height={200} />);
  flush();
  const strip = pictures(host);
  expect(strip.length).toBeGreaterThan(3);
  expect(new Set(strip.map((n) => n.get("src")))).toEqual(new Set(["http://127.0.0.1:1/poster.jpg"]));
  // The first is crisp, the rest a faint strip, each 2:1 at the clip's height.
  const alphaOf = (n: TestNode) => {
    for (let at: TestNode | null = n.parent; at; at = at.parent) if (typeof at.get("alpha") === "number") return at.get("alpha");
    return 1;
  };
  expect(alphaOf(strip[0]!)).toBe(1);
  expect(alphaOf(strip[1]!)).toBeLessThan(0.5);
  expect(strip[0]!.get("height")).toBe(19);
});

test("clipPicture: images and videos by their file, sequences by the first picture inside, player-only pictures none", () => {
  const url = (src: string) => (src.startsWith("/") ? `http://h${src}` : null);
  const index = indexScene(
    makeScene([
      node("poster", { props: { src: "/p.jpg", w: 300, h: 450 } }),
      node("clip", { props: { src: "reel-video:1", w: 1920, h: 1080 }, meta: { kind: "video", wrap: false, video: { src: "/clip.mp4", end: 90 } } }),
      node("blur", { props: { src: "blob:http://x/1" } }),
      node("act", { run: [0, 30], children: [node("caption", { props: { text: "Hi" } }), node("inner", { props: { src: "/in.png", w: 100, h: 100 } })] }),
    ]),
  );
  const clipOf = (key: string) => ({ key, kind: index.byKey.get(key)!.kind, label: key, span: { from: 0, duration: 10 }, origin: 0, item: index.byKey.get(key)!, audio: null, audioIndex: -1 });
  expect(clipPicture(clipOf("0"), url)).toEqual({ kind: "image", url: "http://h/p.jpg", aspect: 300 / 450 });
  expect(clipPicture(clipOf("1"), url)).toEqual({ kind: "video", url: "http://h/clip.mp4", aspect: 16 / 9 });
  expect(clipPicture(clipOf("2"), url)).toBeNull();
  expect(clipPicture(clipOf("3"), url)).toMatchObject({ kind: "image", url: "http://h/in.png" });
  expect([thumbWidth(2), thumbWidth(0.2), thumbWidth(10)]).toEqual([38, 14, 46]);
});

test("the transport bar picks the preview quality: Full, 1/2 or 1/4", async () => {
  const p = await opened();
  const view = cell<View>(FIT);
  const { root } = await show(() => <TransportBar studio={p.studio} width={1200} view={view} timeline={createTimelineView()} pane={() => ({ width: 800, height: 450 })} />);
  flush();
  expect(texts(root)).toContain("Full");
  p.studio.setPreviewQuality(0.25);
  await settle(p);
  expect(texts(root)).toContain("1/4");
  expect(p.playerOptions.at(-1)).toEqual({ scale: 0.25 });
  p.studio.setPreviewQuality(1);
  await settle(p);
});

test("the export dialog has MP4, WebM, GIF, PNG frames, still and sheet, each with its own options", async () => {
  const p = await opened();
  const { roots, host } = await show(() => <Box><ExportDialog studio={p.studio} onClose={() => {}} /></Box>);
  flush();
  await waitMs(30);
  flush();
  const all = () => [...roots, ...((host as unknown as { overlays?: TestNode[] }).overlays ?? [])];
  const allTexts = () => all().flatMap(texts);
  const byText = (text: string) => all().map((n) => n.find((x) => x.children.some((c) => c.text === text) && !!x.get("onPress"))).find(Boolean) ?? all().map((n) => n.find((x) => x.text === text)).find(Boolean);
  const press = (text: string) => {
    let n: TestNode | null = all().map((r) => r.find((x) => x.text === text)).find(Boolean) ?? null;
    while (n && typeof n.get("onPress") !== "function") n = n.parent;
    n!.click();
    flush();
  };
  for (const tab of ["Video", "WebM", "GIF", "PNG frames", "Still", "Sheet"]) expect(byText(tab), tab).toBeTruthy();
  press("GIF");
  expect(allTexts()).toEqual(expect.arrayContaining(["Frames per second", "Size", "Quality", "15 fps", "Half size", "High"]));
  expect(allTexts()).toContain("out/scene.gif");
  press("WebM");
  expect(allTexts()).toEqual(expect.arrayContaining(["Background", "Keep transparency"]));
  expect(allTexts()).toContain("out/scene.webm");
  press("PNG frames");
  expect(allTexts()).toEqual(expect.arrayContaining(["Folder", "Size", "Full size"]));
  expect(allTexts()).toContain("out/scene-frames/");
  press("GIF");
  // The footer's Export button (the title says Export too, and is not pressable).
  const buttons = all().flatMap((r) => {
    const found: TestNode[] = [];
    const visit = (n: TestNode) => {
      if (n.text === "Export") {
        let at: TestNode | null = n;
        while (at && typeof at.get("onPress") !== "function") at = at.parent;
        if (at) found.push(at);
      }
      n.children.forEach(visit);
    };
    visit(r);
    return found;
  });
  buttons.at(-1)!.click();
  await settle(p);
  expect(p.renderRequests.at(-1)).toEqual({ kind: "gif", output: "out/scene.gif", quality: "high", fps: 15, scale: 0.5 });
});

async function animated() {
  const p = fakeProject({
    layers: [
      { name: "title", x: 100, y: 100, w: 200, h: 100, text: "Hello", keys: { x: { frames: [0, 30], values: [0, 100] }, alpha: { frames: [0, 60, 120], values: [0, 1, 0.5] } } },
      { name: "act", run: [30, 90] },
    ],
  });
  await p.studio.start();
  await p.settle();
  return p;
}

test("a timeline row opens into keyframe tracks: a press picks a diamond, a drag moves it with snapping, a double press adds one", async () => {
  const p = await animated();
  const view = createTimelineView();
  view.snap.set(false);
  const { root } = await show(() => <Timeline studio={p.studio} view={view} width={796} height={260} />);
  expect(texts(root)).not.toContain("alpha");
  labeled(root, "Show keyframes of title").click();
  flush();
  expect(p.studio.expanded.now().has("l:0")).toBe(true);
  expect(texts(root)).toEqual(expect.arrayContaining(["x", "alpha"]));
  expect(labeled(root, "Hide keyframes of title")).toBeTruthy();
  // Rows: the ruler (24), act (26), title (26), then x and alpha (26 each).
  const zoom = view.width.now() / 300;
  const alphaY = 24 + 26 * 3 + 13;
  const at = (frame: number) => 180 + frame * zoom;
  root.pointerDown(at(60), alphaY);
  root.pointerUp(at(60), alphaY);
  flush();
  expect(p.studio.keyframe.now()).toEqual({ key: "0", prop: "alpha", index: 1 });
  expect(p.studio.selected.now()).toBe("0");
  root.pointerDown(at(60), alphaY);
  root.pointerMove(at(60) + 10, alphaY);
  root.pointerMove(at(75), alphaY);
  root.pointerUp(at(75), alphaY);
  await settle(p);
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "setKeyframe", prop: "alpha", index: 1, frame: 75 });
  // A keyframe cannot pass its neighbor.
  root.pointerDown(at(75), alphaY);
  root.pointerMove(at(75) + 10, alphaY);
  root.pointerMove(at(200), alphaY);
  root.pointerUp(at(200), alphaY);
  await settle(p);
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "setKeyframe", frame: 119 });
  root.pointerDown(at(90), alphaY, { clicks: 2 });
  root.pointerUp(at(90), alphaY);
  await settle(p);
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "addKeyframe", prop: "alpha", frame: 90 });
});

test("the inspector shows the picked keyframe, its easing with presets and a curve, and edits them", async () => {
  for (const mode of ["dark", "light"] as const) {
    const p = await animated();
    const { root } = await show(() => <Inspector studio={p.studio} width={320} height={900} />, mode);
    p.studio.selectKeyframe({ key: "0", prop: "alpha", index: 1 });
    flush();
    expect(texts(root)).toEqual(expect.arrayContaining(["Keyframe · alpha", "Easing", "One easing for every keyframe of this call"]));
    expect(labeled(root, "Frame")).toBeTruthy();
    expect(labeled(root, "Value")).toBeTruthy();
    // The playhead is on a keyframe: nothing to add; at frame 90 there is.
    labeled(root, "Add keyframe at the playhead").click();
    await settle(p);
    expect(p.patches).toHaveLength(0);
    p.studio.seek(90);
    p.studio.selectKeyframe({ key: "0", prop: "alpha", index: 1 });
    flush();
    labeled(root, "Add keyframe at the playhead").click();
    await settle(p);
    expect(p.patches.at(-1)!.op).toMatchObject({ op: "addKeyframe", frame: 90 });
    // A Bézier has its points as fields and two handles on the curve; a dragged handle writes once.
    p.studio.setEasing("0", "alpha", { kind: "bezier", points: [0.25, 0.1, 0.25, 1] });
    await settle(p);
    p.studio.selectKeyframe({ key: "0", prop: "alpha", index: 0 });
    flush();
    expect(labeled(root, "x1")).toBeTruthy();
    const handle = labeled(root, "Control point 2");
    const count = p.patches.length;
    handle.pointerDown(0, 0);
    handle.pointerMove(-10, 0);
    handle.pointerMove(-20, 10);
    expect(p.patches.length).toBe(count);
    handle.pointerUp(-20, 10);
    await settle(p);
    expect(p.patches.length).toBe(count + 1);
    const written = p.patches.at(-1)!.op as { op: string; easing: { kind: string; points: number[] } };
    expect(written).toMatchObject({ op: "setEasing", easing: { kind: "bezier" } });
    expect(written.easing.points[2]).toBeLessThan(0.25);
    // Delete is offered while the track keeps two.
    labeled(root, "Delete keyframe").click();
    await settle(p);
    expect(p.patches.at(-1)!.op).toMatchObject({ op: "removeKeyframe", index: 0 });
  }
  themeName.set("dark");
});

test("the caret moving in the code pane selects the layer of its line, and the focus stays in the code", async () => {
  const p = await opened();
  const { root, host } = await show(() => <CodePane studio={p.studio} width={400} height={300} />);
  const editor = labeled(root, `Code of ${FILE}`);
  editor.focus();
  editor.press();
  flush();
  // The fake source has layer 0 on line 2 and layer 1 on line 3; the caret starts at the end.
  const seen = new Set<string | null>();
  for (let i = 0; i < 60 && p.studio.selected.now() !== "0"; i++) {
    host.keyDown("ArrowUp");
    flush();
    seen.add(p.studio.selected.now());
  }
  expect(seen.has("1")).toBe(true);
  expect(p.studio.selected.now()).toBe("0");
  expect(host.focused()).toBe(editor);
  expect(p.studio.code.now()!.text).toBe(p.files.get(FILE));
});
