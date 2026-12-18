import { expect, test } from "vitest";
import { siteLink } from "./model/ai.ts";
import { indexScene } from "./model/scene.ts";
import { node, scene } from "./model/testing.ts";
import { DATA, fakeProject, FILE } from "./testing.ts";

const layers = () => [
  { name: "title", x: 10, y: 20, text: "Hello" },
  { name: "caption", x: 1, y: 2, fromData: ["text"] },
  { name: "act", run: [30, 90] as [number, number] },
];
async function opened(audio?: { src: string; from?: number; duration?: number }[]) {
  const p = fakeProject({ layers: layers(), ...(audio ? { audio } : {}) }, { text: "From data" });
  await p.studio.start();
  await p.settle();
  return p;
}

test("a drag shows live and writes once, with the version it was made from", async () => {
  const p = await opened();
  const s = p.studio;
  s.select("0");
  for (const x of [11, 15, 30]) s.preview("0", { x }, "Move title");
  expect(p.patches).toHaveLength(0);
  expect(p.overrides).toHaveLength(3);
  expect(s.live.now().get("0")).toEqual({ x: 30 });
  s.commit();
  await p.settle();
  expect(p.patches).toHaveLength(1);
  expect(p.patches[0]!.op).toMatchObject({ op: "setProps", props: { x: 30 } });
  expect(p.patches[0]!.etags.etag).toMatch(/^e/);
  expect(p.source().layers[0]).toMatchObject({ x: 30, y: 20 });
  expect(s.live.now().size).toBe(0);
  expect(s.selected.now()).toBe("0");
});

test("a canceled drag writes nothing", async () => {
  const p = await opened();
  p.studio.preview("0", { x: 99 }, "Move");
  p.studio.cancelDraft();
  p.studio.commit();
  await p.settle();
  expect(p.patches).toHaveLength(0);
  expect(p.overrides.at(-1)).toBe("clear");
});

test("a prop from a JSON file is written there, with both etags", async () => {
  const p = await opened();
  p.studio.setProps("1", { text: "New", x: 5 }, "Edit");
  await p.settle();
  expect(JSON.parse(p.files.get(DATA)!)).toEqual({ text: "New" });
  expect(p.source().layers[1]!.x).toBe(5);
  const toData = p.patches.find((x) => "props" in x.op && "text" in x.op.props!)!;
  expect(Object.keys(toData.etags).toSorted()).toEqual(["dataEtag", "etag"]);
  // Both files are one step back.
  p.studio.undo();
  await p.settle();
  expect(JSON.parse(p.files.get(DATA)!)).toEqual({ text: "From data" });
  expect(p.source().layers[1]!.x).toBe(1);
});

test("edits made one after the other are each written on the version before", async () => {
  const p = await opened();
  p.studio.setProps("0", { x: 1 }, "a");
  p.studio.setProps("0", { y: 2 }, "b");
  p.studio.setProps("0", { text: "c" }, "c");
  await p.settle();
  expect(p.source().layers[0]).toMatchObject({ x: 1, y: 2, text: "c" });
  expect(p.studio.question.now()).toBeNull();
});

test("undo and redo go through visual and code edits in order", async () => {
  const p = await opened();
  const s = p.studio;
  const start = p.files.get(FILE)!;
  s.setProps("0", { x: 50 }, "Move");
  await p.settle();
  const moved = p.files.get(FILE)!;
  s.typed(moved.replace("Hello", "Typed"));
  await s.save();
  await p.settle();
  const typed = p.files.get(FILE)!;
  expect(typed).toContain("Typed");
  s.undo();
  await p.settle();
  expect(p.files.get(FILE)).toBe(moved);
  expect(s.code.now()!.text).toBe(moved);
  s.undo();
  await p.settle();
  expect(p.files.get(FILE)).toBe(start);
  s.redo();
  s.redo();
  await p.settle();
  expect(p.files.get(FILE)).toBe(typed);
});

test("an edit of a file that changed meanwhile asks, and writes only when told to", async () => {
  const p = await opened();
  const s = p.studio;
  const theirs = p.files.get(FILE)!.replace("Hello", "Theirs");
  p.behind(FILE, theirs);
  s.setProps("0", { x: 77 }, "Move");
  await p.settle();
  expect(s.question.now()).toMatchObject({ kind: "edit-conflict", file: FILE });
  expect(p.files.get(FILE)).toBe(theirs);
  const q = s.question.now()!;
  if (q.kind !== "edit-conflict") throw new Error(q.kind);
  q.reapply();
  await p.settle();
  expect(p.source().layers[0]).toMatchObject({ x: 77, text: "Theirs" });
});

test("a save over a changed file asks: cancel keeps both, the disk's text or one's own on request", async () => {
  const p = await opened();
  const s = p.studio;
  const mine = p.files.get(FILE)!.replace("Hello", "Mine");
  const theirs = p.files.get(FILE)!.replace("Hello", "Theirs");
  s.typed(mine);
  p.outside(FILE, theirs);
  await p.settle();
  expect(s.code.now()).toMatchObject({ text: mine, outside: { text: theirs } });
  const first = s.save();
  await p.settle();
  const q = s.question.now()!;
  if (q.kind !== "save-conflict") throw new Error(q.kind);
  q.cancel();
  expect(await first).toBe(false);
  expect(p.files.get(FILE)).toBe(theirs);
  expect(s.code.now()!.text).toBe(mine);
  const second = s.save();
  await p.settle();
  const again = s.question.now()!;
  if (again.kind !== "save-conflict") throw new Error(again.kind);
  again.overwrite();
  expect(await second).toBe(true);
  expect(p.files.get(FILE)).toBe(mine);
});

test("a clean code pane follows the file; an undo over a change from outside is not offered", async () => {
  const p = await opened();
  p.studio.setProps("0", { x: 3 }, "Move");
  await p.settle();
  expect(p.studio.history.now().past).toHaveLength(1);
  const theirs = p.files.get(FILE)!.replace("Hello", "Theirs");
  p.outside(FILE, theirs);
  await p.settle();
  expect(p.studio.code.now()!.text).toBe(theirs);
  expect(p.studio.history.now().past).toHaveLength(0);
});

test("a panel edit of a file with unsaved text asks first", async () => {
  const p = await opened();
  const s = p.studio;
  s.typed(p.files.get(FILE)!.replace("Hello", "Draft"));
  s.setProps("0", { x: 9 }, "Move");
  await p.settle();
  const q = s.question.now()!;
  if (q.kind !== "unsaved") throw new Error(q.kind);
  expect(p.patches).toHaveLength(0);
  q.save();
  await p.settle();
  expect(p.source().layers[0]).toMatchObject({ text: "Draft", x: 9 });
});

test("clips write their timing; deleting and adding follow the selection", async () => {
  const p = await opened([{ src: "/m.mp3", from: 0, duration: 4 }]);
  const s = p.studio;
  const act = s.index.now()!.all.find((i) => i.node.label === "act")!;
  s.setTiming(act.key, { from: 40 }, "Move act");
  await p.settle();
  expect(p.source().layers[2]!.run).toEqual([40, 100]);
  s.setAudio(0, { volume: 0.5 }, "Volume");
  await p.settle();
  expect(p.source().audio![0]).toMatchObject({ volume: 0.5 });
  s.addNode("text", { text: "Hi" }, "text", "Add");
  await p.settle();
  expect(s.index.now()!.byKey.get(s.selected.now()!)!.node.label).toBe("text");
  s.remove(s.selected.now()!, "Delete");
  await p.settle();
  expect(p.source().layers.map((l) => l.name)).toEqual(["title", "caption", "act"]);
  expect(s.selected.now()).toBeNull();
});

test("playback follows the clock, loops or stops at the end", async () => {
  const p = await opened();
  const s = p.studio;
  s.loop.set(false);
  s.play();
  p.advance(1000);
  expect(s.frame.now()).toBe(30);
  p.advance(20_000);
  expect([s.frame.now(), s.playing.now()]).toEqual([299, false]);
  s.loop.set(true);
  s.seek(298);
  s.play();
  p.advance(100);
  expect(s.frame.now()).toBeLessThan(5);
  expect(s.playing.now()).toBe(true);
  s.pause();
});

test("an export reports its progress and its end; a stopped one is not a failure", async () => {
  const p = await opened();
  const s = p.studio;
  const job = (await s.startExport({ kind: "video", output: "out/a.mp4" }))!;
  p.send({ type: "render-progress", id: "0", jobId: job.jobId, percent: 40, encodedFrames: 4 });
  expect(s.jobs.now()[0]).toMatchObject({ percent: 40, output: "out/a.mp4" });
  s.cancelExport(job);
  await p.settle();
  expect(s.jobs.now()[0]!.status).toBe("cancelled");
  expect(s.notice.now()).toMatchObject({ key: "exportCancelled", tone: "info" });
});

test("dirtyFiles tracks unsaved edits across file switches until saved or discarded", async () => {
  const p = await opened();
  const s = p.studio;
  expect([...s.dirtyFiles.now()]).toEqual([]);
  s.typed(`${p.files.get(FILE)!}\n`);
  expect([...s.dirtyFiles.now()]).toEqual([FILE]);
  await s.openFile(DATA);
  expect(s.code.now()!.path).toBe(DATA);
  expect([...s.dirtyFiles.now()]).toEqual([FILE]);
  s.typed(p.files.get(DATA)!.replace("From data", "Edited data"));
  expect([...s.dirtyFiles.now()].toSorted()).toEqual([DATA, FILE]);
  await s.save();
  await p.settle();
  expect([...s.dirtyFiles.now()]).toEqual([FILE]);
  await s.openFile(FILE);
  s.discard();
  expect([...s.dirtyFiles.now()]).toEqual([]);
});

test("closeFile activates an adjacent tab, clears code when all tabs close, and openFile reopens a closed tab", async () => {
  const p = await opened();
  const s = p.studio;
  expect(s.openTabs.now()).toEqual([FILE, DATA]);
  expect(s.code.now()!.path).toBe(FILE);

  // Closing the active first tab activates the adjacent tab (DATA).
  s.closeFile(FILE);
  await p.settle();
  expect(s.openTabs.now()).toEqual([DATA]);
  expect(s.code.now()!.path).toBe(DATA);

  // Closing the last open tab leaves code null and openTabs empty.
  s.closeFile(DATA);
  await p.settle();
  expect(s.openTabs.now()).toEqual([]);
  expect(s.code.now()).toBeNull();

  // Reopening a closed file restores its tab and loads its text.
  await s.openFile(FILE);
  await p.settle();
  expect(s.openTabs.now()).toEqual([FILE]);
  expect(s.code.now()!.path).toBe(FILE);
});

test("createComposition creates a project, refreshes the list, opens it, and handles SSE additions", async () => {
  const p = await opened();
  const s = p.studio;
  const created = await s.createComposition({ name: "my-intro", template: "title", width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101014" });
  expect(created).toMatchObject({ id: "1", name: "my-intro/scene.ts" });
  expect(p.createdRequests).toHaveLength(1);
  expect(s.compositions.now().map((c) => c.id)).toEqual(["0", "1"]);
  expect(s.currentId.now()).toBe("1");
  expect(s.notice.now()).toMatchObject({ key: "created", tone: "success", detail: "my-intro/scene.ts" });

  // Server SSE announcement adds another composition without duplicating existing ones.
  p.send({
    type: "compositions",
    id: "2",
    composition: { id: "2", name: "other/scene.ts", entry: "scene.ts", url: "http://127.0.0.1:9/", version: 1, error: null, data: [], problems: null },
  });
  expect(s.compositions.now().map((c) => c.id)).toEqual(["0", "1", "2"]);
});

test("toggling hidden on a multi-node helper child hides only that one node without patching the shared call", async () => {
  const p = await opened();
  const s = p.studio;
  // Build a scene with a single-node heading (line 15) and a multi-node barChart call (line 16)
  // producing a parent group + sibling children sharing the same source call site (`count > 1`).
  const etag = s.index.now()!.all[0]!.node.source!.etag!;
  const sharedSource = { file: FILE, absFile: `/p/${FILE}`, line: 16, column: 5, syntax: "stage-call" as const, etag, props: {} };
  const barAmericas = { ...node("regions bar Americas", { id: 11 }), source: sharedSource };
  const barOceania = { ...node("regions bar Oceania", { id: 12 }), source: sharedSource };
  const regionsGroup = { ...node("regions", { id: 10, children: [barAmericas, barOceania] }), source: sharedSource };
  const heading = { ...node("heading", { id: 1, props: { text: "Title" } }), source: { file: FILE, absFile: `/p/${FILE}`, line: 2, column: 1, syntax: "stage-call" as const, etag, props: {} } };
  s.index.set(indexScene(scene([heading, regionsGroup])));

  const oceaniaItem = s.index.now()!.all.find((i) => i.node.label === "regions bar Oceania")!;
  const americasItem = s.index.now()!.all.find((i) => i.node.label === "regions bar Americas")!;
  const regionsItem = s.index.now()!.all.find((i) => i.node.label === "regions")!;
  const patchesBefore = p.patches.length;
  const overridesBefore = p.overrides.length;

  // Hide only `regions bar Oceania`: applies a per-node preview override for node 12 only, zero patches written.
  s.setProps(oceaniaItem.key, { hidden: true }, "Hidden of regions bar Oceania");
  await p.settle();
  expect(p.patches).toHaveLength(patchesBefore);
  expect(p.overrides.slice(overridesBefore)).toEqual([[{ nodeId: 12, props: { hidden: true } }]]);
  expect(s.hiddenOverrides.now().get(oceaniaItem.key)).toBe(true);
  expect(s.hiddenOverrides.now().has(americasItem.key)).toBe(false);
  expect(s.hiddenOverrides.now().has(regionsItem.key)).toBe(false);

  // Canceling an unrelated draft clears transient drag overrides but re-applies active per-node hidden overrides.
  s.preview("0", { x: 42 }, "Move heading");
  s.cancelDraft();
  expect(p.overrides.at(-1)).toEqual([{ nodeId: 12, props: { hidden: true } }]);

  // Show `regions bar Oceania` again: clears override and sends hidden: false for node 12 only, still zero patches.
  s.setProps(oceaniaItem.key, { hidden: false }, "Hidden of regions bar Oceania");
  await p.settle();
  expect(p.patches).toHaveLength(patchesBefore);
  expect(p.overrides.at(-1)).toEqual([{ nodeId: 12, props: { hidden: false } }]);
  expect(s.hiddenOverrides.now().size).toBe(0);

  // Single-node layer (`source.count === 1`) still patches scene.ts normally.
  const headingItem = s.index.now()!.all.find((i) => i.node.label === "heading")!;
  s.setProps(headingItem.key, { hidden: true }, "Hidden of heading");
  await p.settle();
  expect(p.patches).toHaveLength(patchesBefore + 1);
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "setProps", props: { hidden: true } });
});

test("multi-select, multi-move, and alignSelected edit multiple layers in one undo step", async () => {
  const p = fakeProject({
    layers: [
      { name: "a", x: 100, y: 100, w: 200, h: 100 },
      { name: "b", x: 400, y: 300, w: 100, h: 200 },
    ],
  });
  await p.studio.start();
  await p.settle();
  const s = p.studio;

  // Single align relative to stage (1920x1080).
  s.select("0");
  s.alignSelected("centerH");
  await p.settle();
  expect(p.source().layers[0]!.x).toBe(860);

  // Shift+Click toggles multi-select; aligning left aligns both to their selection left edge (400).
  s.select("1", { toggle: true });
  expect(s.selection.now()).toEqual(["0", "1"]);
  s.alignSelected("left");
  await p.settle();
  expect(p.source().layers[0]!.x).toBe(400);
  expect(p.source().layers[1]!.x).toBe(400);

  // One Undo restores both layers.
  s.undo();
  await p.settle();
  expect(p.source().layers[0]!.x).toBe(860);
  expect(p.source().layers[1]!.x).toBe(400);

  // Multi-drag previews and commits both layers in one undo step.
  s.selectMany(["0", "1"]);
  s.previewMany(
    [
      { key: "0", props: { x: 880, y: 120 } },
      { key: "1", props: { x: 420, y: 320 } },
    ],
    "Move 2 layers",
  );
  expect(s.live.now().size).toBe(2);
  s.commit();
  await p.settle();
  expect(p.source().layers[0]).toMatchObject({ x: 880, y: 120 });
  expect(p.source().layers[1]).toMatchObject({ x: 420, y: 320 });
  s.undo();
  await p.settle();
  expect(p.source().layers[0]).toMatchObject({ x: 860, y: 100 });
  expect(p.source().layers[1]).toMatchObject({ x: 400, y: 300 });
});

test("track lock, track mute, markers, and clip splitting work cleanly with undo", async () => {
  const p = await opened([{ src: "/music.mp3", from: 0, duration: 4 }]);
  const s = p.studio;

  // Lock layer 0 track (`l:0`): prevents align & reports isItemLocked.
  s.toggleTrackLock("l:0");
  expect(s.isItemLocked("0")).toBe(true);
  s.select("0");
  s.alignSelected("right");
  await p.settle();
  expect(p.source().layers[0]!.x).toBe(10);
  s.toggleTrackLock("l:0");
  expect(s.isItemLocked("0")).toBe(false);

  // Mute layer 0 track (`l:0`): hides node in preview via override without touching source file.
  const patchesBefore = p.patches.length;
  s.toggleTrackMute("l:0");
  expect(p.patches).toHaveLength(patchesBefore);
  expect(p.overrides.at(-1)).toEqual([{ nodeId: s.index.now()!.byKey.get("0")!.node.id, props: { hidden: true } }]);
  s.toggleTrackMute("l:0");

  // Markers: add, update, toggle, remove, sorted by frame.
  const m1 = s.addMarker(60, "Beat 1", "warning");
  const m2 = s.addMarker(15, "Intro", "accent");
  expect(s.markers.now().map((m) => [m.frame, m.label])).toEqual([
    [15, "Intro"],
    [60, "Beat 1"],
  ]);
  s.updateMarker(m1.id, { label: "Drop", color: "destructive" });
  expect(s.markers.now()[1]).toMatchObject({ label: "Drop", color: "destructive" });
  s.seek(15);
  s.toggleMarker(); // removes marker at frame 15
  expect(s.markers.now().map((m) => m.id)).toEqual([m1.id]);
  s.removeMarker(m1.id);
  expect(s.markers.now()).toEqual([]);
  void m2;

  // Split sequence `act` (run 30..90) at frame 50 -> two sequences [30..50] and [50..90] in one undo step.
  const act = s.index.now()!.all.find((i) => i.node.label === "act")!;
  s.select(act.key);
  s.seek(50);
  expect(s.canSplit()).toBe(true);
  s.splitClip();
  await p.settle();
  expect(p.source().layers.filter((l) => l.run).map((l) => l.run)).toEqual([
    [30, 50],
    [50, 90],
  ]);
  s.undo();
  await p.settle();
  expect(p.source().layers.filter((l) => l.run).map((l) => l.run)).toEqual([[30, 90]]);

  // Split audio track `audio:0` (0..120 frames = 4s at 30fps) at frame 60 (2s) -> two tracks in one undo step.
  s.select("audio:0");
  s.seek(60);
  expect(s.canSplit()).toBe(true);
  s.splitClip();
  await p.settle();
  expect(p.source().audio).toHaveLength(2);
  expect(p.source().audio![0]).toMatchObject({ from: 0, duration: 2 });
  expect(p.source().audio![1]).toMatchObject({ src: "/music.mp3", from: 60, trimStart: 2, duration: 2 });
  s.undo();
  await p.settle();
  expect(p.source().audio).toHaveLength(1);
});

test("audio playback syncs with play, pause, seek, loop, master volume/mute, and waveform preparation", async () => {
  const calls: string[] = [];
  const fakeAudio = {
    prepare(tracks: readonly { src: string }[], _baseUrl: string, onWaveform: (src: string, data: { peaks: readonly number[]; duration: number }) => void) {
      calls.push(`prepare:${tracks.length}`);
      for (const tr of tracks) onWaveform(tr.src, { peaks: [0.2, 0.8, 0.4], duration: 4 });
    },
    play(_tracks: readonly unknown[], _baseUrl: string, frame: number, _fps: number, _dur: number, muted: ReadonlySet<number>) {
      calls.push(`play:${frame}:${[...muted].join(",")}`);
    },
    stop() {
      calls.push("stop");
    },
    setMaster(volume: number, muted: boolean) {
      calls.push(`master:${volume}:${muted}`);
    },
    setMutedTracks(muted: ReadonlySet<number>) {
      calls.push(`mutedTracks:${[...muted].join(",")}`);
    },
    scrub(_tracks: readonly unknown[], _baseUrl: string, frame: number) {
      calls.push(`scrub:${frame}`);
    },
    dispose() {
      calls.push("dispose");
    },
  };
  const p = fakeProject({ layers: [{ name: "title", x: 10, y: 20 }], audio: [{ src: "/beat.mp3", from: 0, duration: 4 }] }, {}, {}, fakeAudio);
  await p.studio.start();
  await p.settle();
  const s = p.studio;

  expect(s.waveforms.now().get("/beat.mp3")).toEqual({ peaks: [0.2, 0.8, 0.4], duration: 4 });
  s.setVolume(0.5);
  s.toggleMute();
  s.toggleMute();
  s.play();
  expect(calls).toContain("play:0:");
  s.toggleTrackMute("a:0");
  expect(calls).toContain("mutedTracks:0");
  s.pause();
  expect(calls.at(-1)).toBe("stop");
  s.seek(45, { scrub: true });
  expect(calls).toContain("scrub:45");
  s.stop();
  expect(calls.at(-1)).toBe("dispose");
});

test("the preview quality opens the player again at that scale and keeps the frame", async () => {
  const p = await opened();
  const s = p.studio;
  expect(s.previewQuality.now()).toBe(1);
  expect(p.playerOptions.at(-1)).toEqual({ scale: 1 });
  s.seek(42);
  await p.settle();
  s.setPreviewQuality(0.5);
  await p.settle();
  expect(s.previewQuality.now()).toBe(0.5);
  expect(p.playerOptions.at(-1)).toEqual({ scale: 0.5 });
  expect(p.drawn.at(-1)).toBe(42);
  // The scene keeps the video's own size: selection and drags use composition pixels.
  expect(s.config.now()).toMatchObject({ width: 1920, height: 1080 });
  const opens = p.playerOptions.length;
  s.setPreviewQuality(0.5);
  s.setPreviewQuality(3 as never);
  await p.settle();
  expect(p.playerOptions.length).toBe(opens);
  s.setPreviewQuality(0.25);
  await p.settle();
  expect(p.playerOptions.at(-1)).toEqual({ scale: 0.25 });
  s.setPreviewQuality(1);
  await p.settle();
});

test("a zoomed preview asks the player for the part it shows, once, and again after the player opens anew", async () => {
  const p = await opened();
  const s = p.studio;
  await p.settle();
  const part = { x: 400, y: 200, w: 900, h: 500, scale: 2.5 };
  s.previewView(part, { x: 600, y: 300, w: 400, h: 250 });
  await p.settle();
  expect(p.views).toEqual([part]);
  // A pan within the part drawn at the same scale draws nothing again.
  s.previewView({ ...part, x: 410 }, { x: 610, y: 300, w: 400, h: 250 });
  await p.settle();
  expect(p.views).toHaveLength(1);
  // Another scale (a zoom, another pixel ratio) does.
  s.previewView({ ...part, scale: 3 }, { x: 600, y: 300, w: 400, h: 250 });
  await p.settle();
  expect(p.views.at(-1)).toEqual({ ...part, scale: 3 });
  // A new player (the preview's quality) gets the view the preview wants.
  const before = p.views.length;
  s.setPreviewQuality(0.5);
  await p.settle();
  expect(p.views.length).toBe(before + 1);
  expect(p.views.at(-1)).toEqual({ ...part, scale: 3 });
});

test("public files resolve against the composition's player folder; the player's own sources do not", async () => {
  const p = await opened();
  const s = p.studio;
  expect(s.assetUrl("/poster.jpg")).toBe("http://127.0.0.1:1/poster.jpg");
  expect(s.assetUrl("images/a b.png")).toBe("http://127.0.0.1:1/images/a%20b.png");
  expect(s.assetUrl("data:image/png;base64,AA")).toBe("data:image/png;base64,AA");
  expect(s.assetUrl("blob:http://x/1")).toBeNull();
  expect(s.assetUrl("reel-svg:3")).toBeNull();
  expect(s.assetUrl("")).toBeNull();
});

test("keyframes: a move writes the call's own frame, add/remove/value/easing write, undo takes each back, and the pick follows", async () => {
  const p = fakeProject({
    layers: [
      { name: "title", x: 10, y: 20, text: "Hello", keys: { alpha: { frames: [0, 10, 30], values: [0, 1, 0.5] } } },
      { name: "act", run: [30, 90] },
    ],
  });
  await p.studio.start();
  await p.settle();
  const s = p.studio;
  s.selectKeyframe({ key: "0", prop: "alpha", index: 1 });
  expect(s.selected.now()).toBe("0");
  s.moveKeyframe({ key: "0", prop: "alpha", index: 1 }, 14);
  await p.settle();
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "setKeyframe", prop: "alpha", index: 1, frame: 14 });
  expect(p.patches.at(-1)!.etags.etag).toMatch(/^e/);
  expect(s.keyframe.now()).toEqual({ key: "0", prop: "alpha", index: 1 });
  s.setKeyframeValue({ key: "0", prop: "alpha", index: 1 }, 0.8);
  s.setEasing("0", "alpha", { kind: "out", curve: "cubic" });
  await p.settle();
  const keys = () => (p.source().layers[0]!.keys as { alpha: { frames: number[]; values: number[]; easing?: unknown } }).alpha;
  expect(keys()).toEqual({ frames: [0, 14, 30], values: [0, 0.8, 0.5], easing: { kind: "out", curve: "cubic" } });
  expect(p.patches.at(-1)!.op).toMatchObject({ op: "setEasing", fps: 30 });
  // Added at the playhead with the value the track has there, and picked.
  s.seek(22);
  s.addKeyframe("0", "alpha");
  await p.settle();
  expect(keys().frames).toEqual([0, 14, 22, 30]);
  expect(keys().values[2]).toBeGreaterThan(0.5);
  expect(s.keyframe.now()).toEqual({ key: "0", prop: "alpha", index: 2 });
  s.removeKeyframe({ key: "0", prop: "alpha", index: 2 });
  await p.settle();
  expect(keys().frames).toEqual([0, 14, 30]);
  expect(s.keyframe.now()).toBeNull();
  // Each was one step.
  for (let i = 0; i < 5; i++) {
    s.undo();
    await p.settle();
  }
  expect(keys()).toEqual({ frames: [0, 10, 30], values: [0, 1, 0.5] });
  // Another layer picked lets go of the keyframe.
  s.selectKeyframe({ key: "0", prop: "alpha", index: 0 });
  s.select("1");
  expect(s.keyframe.now()).toBeNull();
  s.toggleExpanded("l:0");
  expect(s.expanded.now().has("l:0")).toBe(true);
  s.toggleExpanded("l:0");
  expect(s.expanded.now().has("l:0")).toBe(false);
});

test("keyframe edits on a locked track or in the demo write nothing and say why", async () => {
  const layersWithKeys = [{ name: "title", x: 1, keys: { x: { frames: [0, 10], values: [0, 100] } } }];
  const demo = fakeProject({ layers: layersWithKeys }, {}, {}, undefined, { local: false });
  await demo.studio.start();
  await demo.settle();
  demo.studio.moveKeyframe({ key: "0", prop: "x", index: 1 }, 12);
  await demo.settle();
  expect(demo.patches).toHaveLength(0);
  expect(demo.studio.notice.now()).toMatchObject({ key: "demo" });
  // Keyframes are still read and picked in the demo.
  demo.studio.selectKeyframe({ key: "0", prop: "x", index: 1 });
  expect(demo.studio.keyframe.now()).toEqual({ key: "0", prop: "x", index: 1 });

  const p = fakeProject({ layers: layersWithKeys });
  await p.studio.start();
  await p.settle();
  p.studio.toggleTrackLock("l:0");
  p.studio.setEasing("0", "x", { kind: "linear" });
  await p.settle();
  expect(p.patches).toHaveLength(0);
  expect(p.studio.notice.now()).toMatchObject({ key: "trackLocked" });
});

test("the caret on a line of code selects its layer; a line of no layer leaves the selection", async () => {
  const p = await opened();
  const s = p.studio;
  // Layers are on lines 2, 3 and 4 of the fake source; their poses on 100 and after.
  s.selectFromCode(FILE, 3);
  expect(s.selected.now()).toBe("1");
  expect(s.selection.now()).toEqual(["1"]);
  s.selectFromCode(FILE, 50);
  expect(s.selected.now()).toBe("1");
  s.selectFromCode("other.ts", 2);
  expect(s.selected.now()).toBe("1");
  s.selectFromCode(FILE, 2);
  expect(s.selected.now()).toBe("0");
});

test("input props are tried in the player and saved as the defaults in one undo step", async () => {
  const p = fakeProject({ config: { props: { title: "Hello", size: 10 }, schema: { size: { type: "number", min: 0, max: 20 } } }, layers: layers() }, { text: "From data" });
  await p.studio.start();
  await p.settle();
  const s = p.studio;
  s.setInput("title", "Bye");
  await new Promise((r) => setTimeout(r, 200));
  await p.settle();
  expect(p.playerOptions.at(-1)).toMatchObject({ props: { title: "Bye" } });
  s.saveInputs();
  await p.settle();
  expect(p.patches.at(-1)!.op).toEqual({ op: "setDefaultProps", file: FILE, props: { title: "Bye" } });
  expect(p.source().config!.props).toEqual({ title: "Bye", size: 10 });
  expect(s.inputs.now()).toEqual({});
  s.undo();
  await p.settle();
  expect(p.source().config!.props).toEqual({ title: "Hello", size: 10 });
});

test("a preset is inserted at the playhead, its layer selected, and undo takes it out", async () => {
  const p = await opened();
  const s = p.studio;
  s.seek(12);
  s.insertPreset("lowerThird");
  await p.settle();
  const op = p.patches.at(-1)!.op;
  expect(op).toMatchObject({ op: "insertCode", file: FILE, imports: [{ from: "@js-stack/reel", names: ["Easing", "interpolate"] }] });
  expect((op as { code: string }).code).toContain("$stage.sequence({ from: 12,");
  expect(s.index.now()!.byKey.get(s.selected.now()!)!.node.label).toBe("Lower third");
  s.insertPreset("lowerThird");
  await p.settle();
  expect((p.patches.at(-1)!.op as { code: string }).code).toContain('name: "Lower third 2"');
  s.undo();
  s.undo();
  await p.settle();
  expect(p.source().layers).toHaveLength(3);
});

test("Ask AI copies the prompt with the scene's code, and opens a site with it in the address or on the clipboard", async () => {
  const p = await opened();
  const s = p.studio;
  await s.copyPrompt("Make it red");
  expect(p.copied).toHaveLength(1);
  expect(p.copied[0]).toContain("## The current scene (scene.ts)");
  expect(p.copied[0]!.endsWith("Make it red")).toBe(true);
  // A short prompt goes in the address; one too long for it goes on the clipboard.
  const site = { name: "Q", url: "https://q.example/", query: "https://q.example/?q={prompt}" };
  const link = siteLink(site, await s.promptFor("Hi"));
  await s.askSite(site, "Hi");
  expect(p.opened.at(-1)).toBe(link.href);
  expect(p.copied).toHaveLength(link.copy ? 2 : 1);
  p.copied.splice(1);
  await s.askSite({ name: "P", url: "https://p.example/" }, "Hi");
  expect(p.opened.at(-1)).toBe("https://p.example/");
  expect(p.copied).toHaveLength(2);
  expect(s.notice.now()).toMatchObject({ key: "pasteInChat", detail: "P" });
});

test("the static demo tries input props but does not save them or insert presets", async () => {
  const p = fakeProject({ config: { props: { title: "Hello" } }, layers: layers() }, {}, {}, undefined, { local: false });
  await p.studio.start();
  await p.settle();
  p.studio.setInput("title", "Demo");
  p.studio.saveInputs();
  p.studio.insertPreset("title");
  await p.settle();
  expect(p.patches).toHaveLength(0);
  expect(p.studio.notice.now()).toMatchObject({ key: "demo" });
  expect(p.studio.inputs.now()).toEqual({ title: "Demo" });
});
