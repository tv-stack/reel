// The studio's state and everything it does: which composition is open, its player and playback, the
// selection, edits (shown live in the player, then written to the source once), undo and redo, the
// code pane's text, exports. The panels read the cells and call the methods; nothing here draws.
import { ApiError, isConflict, type Etags, type StudioApi } from "./api/client.ts";
import type { Asset, CheckReport, CompositionInfo, CreateCompositionRequest, PatchOp, PatchResult, PropBinding, ReelProblem, RenderJob, RenderRequest, SceneNode, SourceTarget, StudioConfig, StudioEvent } from "./api/types.ts";
import { cell, isBoolean, stored, type Cell } from "./lib/cell.ts";
import { emptyHistory, forget, record, redone, redoPlan, undone, undoPlan, type FileChange, type History } from "./model/history.ts";
import { groupWrites } from "./model/props.ts";
import { indexScene, matchItems, mergeSnapshot, type Clip, type Item, type SceneIndex } from "./model/scene.ts";
import { audioProps, clamp, stepFrame, type Span } from "./model/time.ts";
import { t as translate } from "./i18n/index.ts";
import type { openPlayer as OpenPlayer, Player } from "./player/bridge.ts";

/** One write of an edit, with the versions of the files it was made from. */
export interface Step {
  op: PatchOp;
  etags: Etags;
  /** The file it writes, relative to the composition's folder. */
  file: string;
}

/** A message for the toaster: `key` is a string's key in src/i18n, `detail` the server's own words. */
export interface Notice {
  tone: "success" | "error" | "info";
  key: NoticeKey;
  detail?: string;
}
export type NoticeKey = "saved" | "created" | "editFailed" | "undoFailed" | "exportDone" | "exportFailed" | "exportCancelled" | "uploaded" | "uploadFailed" | "offline" | "nothingToUndo" | "nothingToRedo" | "fixErrorFirst" | "copied" | "demo" | "formatFailed";

/** A question only the user can answer, shown as a dialog until it is. */
export type Question =
  /** A file changed on disk since it was read: take what is there, or put this edit on top of it. */
  | { kind: "edit-conflict"; file: string; useDisk(): void; reapply(): void }
  | { kind: "save-conflict"; file: string; useDisk(): void; overwrite(): void; cancel(): void }
  | { kind: "undo-conflict"; file: string; useDisk(): void; overwrite(): void }
  /** A panel edit would write a file that has unsaved text in the code pane. */
  | { kind: "unsaved"; file: string; save(): void; discard(): void; cancel(): void };

export interface CodeFile {
  path: string;
  /** The text on disk when it was last read or written, and its etag. */
  disk: string;
  etag: string;
  text: string;
  /** The file changed on disk while the text had unsaved edits. */
  outside: { text: string; etag: string } | null;
}

export interface StudioOptions {
  api: StudioApi;
  openPlayer: typeof OpenPlayer;
  /** Draws a frame's pixels in the preview. It owns the bitmap. */
  show(bitmap: ImageBitmap): void;
  /** Milliseconds, and a callback before the next frame: the page's clock, or a test's. */
  now?: () => number;
  nextFrame?: (callback: () => void) => void;
  /** False in the static demo: nothing is saved, uploaded or exported, and each says so. Default true. */
  local?: boolean;
}

/** How long an edit made by steps (arrow keys, typing in a field) waits for the next one before it is written. */
const IDLE = 450;
/** How long to wait for the player to show an edit before the next one goes on anyway. */
const SETTLE = 8000;

export type Studio = ReturnType<typeof createStudio>;

export function createStudio(o: StudioOptions) {
  const { api } = o;
  const local = o.local ?? true;
  const now = o.now ?? (() => performance.now());
  const nextFrame = o.nextFrame ?? ((f: () => void) => void requestAnimationFrame(f));

  const compositions = cell<readonly CompositionInfo[]>([]);
  const currentId = cell<string | null>(null);
  const config = cell<StudioConfig | null>(null);
  const index = cell<SceneIndex | null>(null);
  const frame = cell(0);
  const playing = cell(false);
  const loop = stored("reel-studio.loop", true, isBoolean);
  /** The selected item's key, or an audio clip's (`audio:0`). */
  const selected = cell<string | null>(null);
  /** The version's own error: it does not build, start or draw. The last good picture stays. */
  const error = cell<ReelProblem | null>(null);
  const report = cell<CheckReport | null>(null);
  const loading = cell(true);
  const online = cell(true);
  /** Values being edited, by item key: what the fields show until the scene has them. */
  const live = cell<ReadonlyMap<string, Record<string, unknown>>>(new Map());
  /** Per-node preview visibility overrides for multi-node helper children (`sharedSourceCount > 1`). */
  const hiddenOverrides = cell<ReadonlyMap<string, boolean>>(new Map());
  const history = cell<History>(emptyHistory);
  const busy = cell(false);
  const code = cell<CodeFile | null>(null);
  /** Relative paths of files currently open as tabs in the code pane. */
  const openTabs = cell<readonly string[]>([]);
  /** Relative paths of files in the current composition with unsaved code edits. */
  const dirtyFiles = cell<ReadonlySet<string>>(new Set());
  /** A place to show in the code pane: a new object each time it is asked for. */
  const reveal = cell<{ line: number; column: number } | null>(null);
  const assets = cell<readonly Asset[]>([]);
  const jobs = cell<readonly RenderJob[]>([]);
  const question = cell<Question | null>(null);
  const notice = cell<Notice | null>(null);
  const fps = cell(0);

  const histories = new Map<string, History>();
  const codes = new Map<string, CodeFile>();
  const openTabsById = new Map<string, readonly string[]>();
  let player: Player | null = null;
  /** The version the player shows, and the one being opened. */
  let version = -1;
  let opening = 0;
  let sceneVersion = -1;

  /** Counts how many nodes in `scene` come from the same source call site (`file:line:column`). */
  const sharedSourceCount = (scene: SceneIndex, item: Item): number => {
    const src = item.node.source;
    if (!src) return 0;
    let count = 0;
    for (const other of scene.all) {
      const otherSrc = other.node.source;
      if (otherSrc && otherSrc.file === src.file && otherSrc.line === src.line && otherSrc.column === src.column) count++;
    }
    return count;
  };
  /** Applies active per-node preview visibility overrides to `target`. */
  const applyHiddenOverrides = (target: Player | null, scene: SceneIndex | null) => {
    if (!target || !scene || !hiddenOverrides.now().size) return;
    const list: { nodeId: number; props: Record<string, unknown> }[] = [];
    for (const [k, hidden] of hiddenOverrides.now()) {
      const item = scene.byKey.get(k);
      if (item) list.push({ nodeId: item.node.id, props: { hidden } });
    }
    if (list.length) target.override(list);
  };
  const current = (): CompositionInfo | null => compositions.now().find((c) => c.id === currentId.now()) ?? null;
  const say = (key: NoticeKey, tone: Notice["tone"] = "info", detail?: string) => notice.set({ key, tone, ...(detail ? { detail } : {}) });
  const messageOf = (e: unknown) => (e instanceof Error ? e.message : ((e as ReelProblem | null)?.message ?? String(e)));

  // ---- Waiting for a version ----

  const waiters = new Set<() => void>();
  const changed = () => {
    for (const w of waiters) w();
  };
  /** Resolves once the scene of `wanted` (or a newer one) is in, or it failed. */
  const settled = (id: string, wanted: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(done, SETTLE);
      function done() {
        clearTimeout(timer);
        waiters.delete(check);
        resolve();
      }
      function check() {
        if (currentId.now() !== id || sceneVersion >= wanted || error.now()) done();
      }
      waiters.add(check);
      check();
    });

  /** Waits for a write to show. One that left the code the same (a comment) opens no new player: only the places in the source are read again. */
  async function shownAfterWrite(id: string, wanted: number): Promise<void> {
    if (currentId.now() === id && player && wanted === sceneVersion && !error.now()) await readScene(id, player, version).catch(() => {});
    else await settled(id, wanted);
  }

  // ---- The player ----

  const reportError = async (id: string, problem: ReelProblem) => {
    const mapped = await api.mapError(id, problem).catch(() => problem);
    if (currentId.now() === id) {
      error.set(mapped);
      changed();
    }
  };

  /** Opens the player of the version the server has, and shows it in place of the last one once it drew. */
  async function load(info: CompositionInfo): Promise<void> {
    const turn = ++opening;
    const stale = () => turn !== opening;
    loading.set(true);
    let opened: Player | null = null;
    let shown = false;
    let first: (() => void) | null = null;
    const drew = new Promise<void>((resolve) => (first = resolve));
    try {
      opened = await o.openPlayer(info.url, info.version, {
        onFrame(bitmap, at) {
          if (stale() && !shown) return bitmap.close();
          if (player !== opened && shown) return bitmap.close();
          if (!shown) {
            shown = true;
            player?.close();
            player = opened;
            version = info.version;
          }
          o.show(bitmap);
          meter(at);
          first?.();
          first = null;
        },
        onError(problem) {
          if (!stale()) {
            void reportError(info.id, problem);
            first?.();
          }
        },
      });
      if (stale()) return opened.close();
      error.set(null);
      config.set(opened.config);
      frame.set(clamp(frame.now(), 0, opened.config.durationInFrames - 1));
      opened.draw(frame.now());
      await drew;
      if (stale()) {
        if (player !== opened) opened.close();
        return;
      }
      await readScene(info.id, opened, info.version);
    } catch (e) {
      if (!stale()) await reportError(info.id, e as ReelProblem);
      else opened?.close();
    } finally {
      if (!stale()) loading.set(false);
      changed();
    }
  }

  /**
   * Reads the scene at the current frame, with each node's place in the source. `written`: the source
   * changed since the last one, so the selection is followed and values shown live are in it now.
   */
  async function readScene(id: string, from: Player, at: number, written = true): Promise<void> {
    const snapshot = await from.inspect(frame.now());
    const scene = await api.inspect(id, snapshot);
    if (player !== from || currentId.now() !== id) return;
    const before = index.now();
    const after = indexScene(scene);
    if (before && written) {
      const moved = matchItems(before.all, after.all);
      const key = selected.now();
      if (key && !key.startsWith("audio:")) selected.set(moved.get(key) ?? null);
      else if (key && Number(key.slice(6)) >= scene.audioTracks.length) selected.set(null);
      if (draft) draft.key = draft.key.startsWith("audio:") ? draft.key : (moved.get(draft.key) ?? draft.key);
      const prevHidden = hiddenOverrides.now();
      if (prevHidden.size) {
        const remapped = new Map<string, boolean>();
        for (const [k, v] of prevHidden) {
          const mapped = moved.get(k);
          if (mapped) remapped.set(mapped, v);
        }
        hiddenOverrides.set(remapped);
      }
      // Values written by now show in the scene itself; only the edit still going on stays on top.
      live.set(new Map(draft ? [[draft.key, draft.props]] : []));
      const item = draft && after.byKey.get(draft.key);
      if (draft && item) from.override([{ nodeId: item.node.id, props: draft.props }]);
    }
    applyHiddenOverrides(from, after);
    sceneVersion = at;
    index.set(after);
  }

  /** Reads the scene again at the frame shown: places and values change with it. Merged while one is read. */
  let reading = false;
  let readAgain = false;
  async function refresh(): Promise<void> {
    if (reading) {
      readAgain = true;
      return;
    }
    reading = true;
    try {
      do {
        readAgain = false;
        const from = player;
        const known = index.now();
        const id = currentId.now();
        if (!from || !known || !id || playing.now()) return;
        const snapshot = await from.inspect(frame.now());
        if (player !== from || index.now() !== known) continue;
        const merged = mergeSnapshot(known.scene, snapshot);
        if (merged) index.set(indexScene(merged));
        else await readScene(id, from, version, false);
      } while (readAgain);
    } catch {
      // The player closed or could not draw: its error is shown on its own.
    } finally {
      reading = false;
    }
  }
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const refreshSoon = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refresh(), 60);
  };

  // ---- Playback ----

  // Frames shown in the last second, while playing.
  let shownAt: number[] = [];
  let lastShown = -1;
  function meter(at: number) {
    if (!playing.now() || at === lastShown) return;
    lastShown = at;
    const t = now();
    shownAt.push(t);
    shownAt = shownAt.filter((x) => t - x <= 1000);
    if (shownAt.length > 2) fps.set(Math.round(((shownAt.length - 1) * 1000) / (t - shownAt[0]!)));
  }

  let startedAt = 0;
  let startedFrom = 0;
  let turn = 0;
  function tick(mine: number) {
    const c = config.now();
    if (mine !== turn || !playing.now() || !c) return;
    let at = startedFrom + Math.floor(((now() - startedAt) * c.fps) / 1000);
    if (at >= c.durationInFrames) {
      if (!loop.now()) {
        show(c.durationInFrames - 1);
        pause();
        return;
      }
      at %= c.durationInFrames;
      startedAt = now();
      startedFrom = at;
    }
    if (at !== frame.now()) show(at);
    nextFrame(() => tick(mine));
  }
  const show = (at: number) => {
    frame.set(at);
    player?.draw(at);
  };
  function play() {
    const c = config.now();
    if (!c || playing.now()) return;
    commit();
    startedFrom = frame.now() >= c.durationInFrames - 1 ? 0 : frame.now();
    startedAt = now();
    shownAt = [];
    playing.set(true);
    const mine = ++turn;
    show(startedFrom);
    nextFrame(() => tick(mine));
  }
  function pause() {
    if (!playing.now()) return;
    playing.set(false);
    turn++;
    void refresh();
  }
  function seek(at: number) {
    const c = config.now();
    if (!c) return;
    const next = clamp(Math.round(at), 0, c.durationInFrames - 1);
    if (playing.now()) {
      startedFrom = next;
      startedAt = now();
    }
    if (next === frame.now()) return;
    show(next);
    if (!playing.now()) refreshSoon();
  }
  function step(by: number) {
    const c = config.now();
    if (!c) return;
    pause();
    seek(stepFrame(frame.now(), by, c.durationInFrames));
  }

  // ---- Writing ----

  // One write at a time: each edit is made from the scene the one before it led to.
  let queue: Promise<unknown> = Promise.resolve();
  let queued = 0;
  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    busy.set(++queued > 0);
    const next = queue.then(run, run).finally(() => busy.set(--queued > 0));
    queue = next.catch(() => {});
    return next;
  }

  const relative = (id: string, file: string): string => {
    // Data files come as absolute paths: they are named from the folder of the node's own file.
    const node = index.now()?.all.find((i) => i.node.source?.absFile && i.node.source.absFile !== i.node.source.file)?.node.source;
    const root = node ? node.absFile.slice(0, -node.file.length) : "";
    void id;
    return root && file.startsWith(root) ? file.slice(root.length) : file;
  };

  /** Writes the steps one after the other and records them as one undo step. Returns the last version. */
  async function write(id: string, label: string, steps: readonly Step[]): Promise<number> {
    const changes: FileChange[] = [];
    let last = -1;
    // The source's version as the steps before this one left it.
    const etags = new Map<string, string>();
    try {
      for (const s of steps) {
        const before = await api.readFile(id, s.file);
        const sent = { ...s.etags, ...(s.etags.etag && etags.has(s.etags.etag) ? { etag: etags.get(s.etags.etag)! } : {}) };
        const result: PatchResult = await api.patch(id, s.op, sent);
        last = Math.max(last, result.version);
        if (!result.changed) continue;
        const after = await api.readFile(id, result.file);
        if (s.etags.etag && !result.sourceEtag) etags.set(s.etags.etag, result.etag);
        changes.push({ file: result.file, before: before.text, beforeEtag: result.previousEtag, after: after.text, afterEtag: result.etag });
        followCode(id, result.file, after.text, result.etag);
      }
    } finally {
      if (changes.length) keep(id, record(historyOf(id), { label, changes }));
    }
    return last;
  }
  const historyOf = (id: string) => (id === currentId.now() ? history.now() : (histories.get(id) ?? emptyHistory));
  const keep = (id: string, next: History) => {
    histories.set(id, next);
    if (id === currentId.now()) history.set(next);
  };

  /** Runs `then` once the code pane has no unsaved text in `files`: asks when it has. */
  function afterUnsaved(files: readonly string[], then: () => void, cancel: () => void) {
    const open = code.now();
    if (!open || open.text === open.disk || !files.includes(open.path)) return then();
    question.set({
      kind: "unsaved",
      file: open.path,
      save() {
        question.set(null);
        void save().then((ok) => (ok ? then() : cancel()));
      },
      discard() {
        question.set(null);
        discard();
        then();
      },
      cancel() {
        question.set(null);
        cancel();
      },
    });
  }

  /**
   * Makes an edit of the item with `key`: `plan` gives its steps from the item as it is when its turn
   * comes (an earlier edit or a newer file may have moved it).
   */
  function edit(label: string, key: string | null, plan: (item: Item | null, scene: SceneIndex) => readonly Step[], after?: () => void): void {
    const id = currentId.now();
    const scene = index.now();
    if (!id || !scene) return;
    const giveUp = () => {
      player?.clear();
      applyHiddenOverrides(player, index.now());
      live.set(new Map());
    };
    if (error.now()) {
      say("fixErrorFirst", "error");
      return giveUp();
    }
    const files = plan(key ? (scene.byKey.get(key) ?? null) : null, scene).map((s) => s.file);
    afterUnsaved(
      files,
      () =>
        void enqueue(async () => {
          const latest = index.now();
          if (currentId.now() !== id || !latest) return;
          // Earlier edits may have moved it: follow it from the scene the edit was made on.
          const moved = latest === scene || !key ? key : (matchItems(scene.all, latest.all).get(key) ?? null);
          const item = moved ? (latest.byKey.get(moved) ?? null) : null;
          if (key && !key.startsWith("audio:") && !item) return giveUp();
          try {
            const at = await write(id, label, plan(item, latest));
            if (at >= 0) await shownAfterWrite(id, at);
            after?.();
          } catch (e) {
            giveUp();
            if (isConflict(e)) {
              const file = files[0] ?? "";
              await askAboutConflict(id, file, () => edit(label, key, plan, after));
            } else say("editFailed", "error", messageOf(e));
          }
        }),
      giveUp,
    );
  }

  /** A file changed on disk under an edit: shows the version there, or makes the edit again on it. */
  async function askAboutConflict(id: string, file: string, again: () => void): Promise<void> {
    question.set({
      kind: "edit-conflict",
      file,
      useDisk() {
        question.set(null);
        void sync(id);
      },
      reapply() {
        question.set(null);
        void sync(id).then(again);
      },
    });
  }

  /** Reads what is on disk now: the composition's version, its scene's sources and the open file. */
  async function sync(id: string): Promise<void> {
    const list = await api.compositions();
    compositions.set(list);
    const info = list.find((c) => c.id === id);
    if (!info || currentId.now() !== id) return;
    if (info.version !== version) await load(info);
    else if (player) await readScene(id, player, version);
    await readCode();
  }

  /** The edit in progress: shown in the player now, written by `commit`. */
  let draft: { key: string; label: string; props: Record<string, unknown> } | null = null;
  let draftTimer: ReturnType<typeof setTimeout> | undefined;

  /** Shows new props of an item without writing them: a drag, a slider, typing. */
  function preview(key: string, props: Record<string, unknown>, label: string): void {
    if (draft && draft.key !== key) commit();
    clearTimeout(draftTimer);
    const item = index.now()?.byKey.get(key);
    if (!item) return;
    draft = { key, label, props: { ...draft?.props, ...props } };
    live.update((m) => new Map(m).set(key, { ...m.get(key), ...props }));
    const drawn = Object.fromEntries(Object.entries(draft.props).filter(([k]) => !NOT_DRAWN.has(k)));
    if (Object.keys(drawn).length) player?.override([{ nodeId: item.node.id, props: drawn }]);
  }
  /** `preview`, then one write once no other step follows for a moment. */
  function nudge(key: string, props: Record<string, unknown>, label: string): void {
    preview(key, props, label);
    draftTimer = setTimeout(commit, IDLE);
  }
  /** Writes the edit in progress, in one step. */
  function commit(): void {
    clearTimeout(draftTimer);
    const d = draft;
    draft = null;
    if (!d) return;
    edit(d.label, d.key, (item) => (item ? propSteps(item.node, d.props) : []));
  }
  /** Takes the edit in progress back. */
  function cancelDraft(): void {
    clearTimeout(draftTimer);
    if (!draft) return;
    draft = null;
    live.set(new Map());
    player?.clear();
    applyHiddenOverrides(player, index.now());
  }

  /** The patches that write `props` of a node: one per file they are in, the data files first. */
  function propSteps(node: SceneNode, props: Record<string, unknown>): Step[] {
    const { source } = node;
    const id = currentId.now();
    if (!source || !id) return [];
    const target: SourceTarget = { file: source.file, line: source.line, column: source.column };
    return groupWrites(source.props as Record<string, PropBinding>, props)
      .toSorted((a, b) => Number(!a.dataFile) - Number(!b.dataFile))
      .map((g) => ({
        op: { op: "setProps", target, props: g.props },
        etags: { ...(source.etag ? { etag: source.etag } : {}), ...(g.dataEtag ? { dataEtag: g.dataEtag } : {}) },
        file: g.dataFile ? relative(id, g.dataFile) : source.file,
      }));
  }
  const targetOf = (node: SceneNode): { target: SourceTarget; etags: Etags; file: string } | null => {
    const s = node.source;
    return s ? { target: { file: s.file, line: s.line, column: s.column }, etags: s.etag ? { etag: s.etag } : {}, file: s.file } : null;
  };

  /** Writes props of an item at once (a switch, a choice, a color picked). */
  function setProps(key: string, props: Record<string, unknown>, label: string): void {
    const propKeys = Object.keys(props);
    const scene = index.now();
    const item = scene?.byKey.get(key);
    // Multi-node helper calls (e.g. barChart/lineChart/pieChart) create many nodes from one source
    // call site: toggling `hidden` uses a per-node preview override so only that node hides and the
    // shared helper call in source is left untouched.
    if (propKeys.length === 1 && propKeys[0] === "hidden" && scene && item && sharedSourceCount(scene, item) > 1) {
      const next = props.hidden === true;
      const sourceHidden = item.node.source?.props.hidden?.value === true;
      hiddenOverrides.update((m) => {
        const copy = new Map(m);
        if (next === sourceHidden) copy.delete(key);
        else copy.set(key, next);
        return copy;
      });
      player?.override([{ nodeId: item.node.id, props: { hidden: next } }]);
      return;
    }
    preview(key, props, label);
    commit();
  }

  /** Moves or trims a clip: a sequence's timing in its call, a sound's in the composition's list. */
  function setSpan(clip: Clip, span: Span, label: string): void {
    if (span.from === clip.span.from && span.duration === clip.span.duration) return;
    const c = config.now();
    if (!c) return;
    if (clip.audio) {
      const at = clip.audioIndex;
      edit(label, clip.key, (_, scene) => {
        const track = scene.scene.audioTracks[at];
        return track?.source ? [{ op: { op: "setAudio", file: track.source.file, index: track.source.index, props: audioProps(clip.span, span, track, c.fps) }, etags: { etag: track.source.etag }, file: track.source.file }] : [];
      });
      return;
    }
    edit(label, clip.key, (item) => {
      const t = item && targetOf(item.node);
      if (!t) return [];
      const timing = {
        ...(span.from !== clip.span.from ? { from: span.from - clip.origin } : {}),
        ...(span.duration !== clip.span.duration ? { durationInFrames: span.duration } : {}),
      };
      return [{ op: { op: "setSequenceTiming", target: t.target, ...timing }, etags: t.etags, file: t.file }];
    });
  }

  /** Sets a sequence's start (on its parent's timeline) or its length. */
  function setTiming(key: string, timing: { from?: number; durationInFrames?: number }, label: string): void {
    edit(label, key, (item) => {
      const t = item && targetOf(item.node);
      return t ? [{ op: { op: "setSequenceTiming", target: t.target, ...timing }, etags: t.etags, file: t.file }] : [];
    });
  }

  /** Changes the video itself: its size, length, speed, background. */
  function setConfig(props: Record<string, unknown>, label: string): void {
    const info = current();
    if (!info) return;
    edit(label, null, (_, scene) => {
      const etag = entryEtag(scene, info.entry);
      return [{ op: { op: "setConfig", file: info.entry, config: props }, etags: etag ? { etag } : {}, file: info.entry }];
    });
  }
  /** The version of the composition's own file the scene was read from. */
  const entryEtag = (scene: SceneIndex, entry: string) =>
    scene.all.find((i) => i.node.source?.file === entry && i.node.source.etag)?.node.source?.etag ?? scene.scene.audioTracks.find((a) => a.source?.file === entry)?.source?.etag;

  function setAudio(at: number, props: Record<string, unknown>, label: string): void {
    edit(label, `audio:${at}`, (_, scene) => {
      const s = scene.scene.audioTracks[at]?.source;
      return s ? [{ op: { op: "setAudio", file: s.file, index: s.index, props }, etags: { etag: s.etag }, file: s.file }] : [];
    });
  }

  /** Adds a layer: inside or after the selected one when it can hold or follow it, else at the top. */
  function addNode(kind: "view" | "text" | "sequence", props: Record<string, unknown>, name: string, label: string): void {
    const info = current();
    if (!info) return;
    const key = selected.now();
    const anchor = key && !key.startsWith("audio:") ? key : null;
    const count = index.now()?.all.length ?? 0;
    edit(
      label,
      anchor,
      (item, scene) => {
        // Only a whole statement of its own can be followed; anything else adds at the end.
        const source = item?.node.source;
        const t = item && source?.file === info.entry && item.kind !== "cover" ? targetOf(item.node) : null;
        const etag = entryEtag(scene, info.entry);
        return [
          {
            op: { op: "addNode", file: info.entry, kind, props, name, ...(t && (source?.syntax === "stage-sequence" || source?.syntax === "jsx-sequence") ? { anchor: t.target, position: "inside" as const } : {}) },
            etags: etag ? { etag } : {},
            file: info.entry,
          },
        ];
      },
      () => {
        // Select what was added.
        const all = index.now()?.all ?? [];
        if (all.length > count) selected.set(all.findLast((i) => i.node.meta.name === name || i.node.source?.variableName === name)?.key ?? selected.now());
      },
    );
  }

  function remove(key: string, label: string): void {
    if (key.startsWith("audio:")) {
      const at = Number(key.slice(6));
      edit(label, key, (_, scene) => {
        const s = scene.scene.audioTracks[at]?.source;
        return s ? [{ op: { op: "deleteAudio", file: s.file, index: s.index }, etags: { etag: s.etag }, file: s.file }] : [];
      }, () => selected.set(null));
      return;
    }
    edit(label, key, (item) => {
      const t = item && targetOf(item.node);
      return t ? [{ op: { op: "deleteNode", target: t.target }, etags: t.etags, file: t.file }] : [];
    });
  }

  function addAudio(src: string, label: string): void {
    const info = current();
    if (!info) return;
    const from = frame.now();
    edit(label, null, (_, scene) => {
      const etag = entryEtag(scene, info.entry);
      return [{ op: { op: "addAudio", file: info.entry, props: { src, ...(from ? { from } : {}) } }, etags: etag ? { etag } : {}, file: info.entry }];
    });
  }

  // ---- Undo and redo ----

  function travel(back: boolean): void {
    const id = currentId.now();
    if (!id) return;
    commit();
    void enqueue(async () => {
      const plan = back ? undoPlan(history.now()) : redoPlan(history.now());
      if (!plan || currentId.now() !== id) return say(back ? "nothingToUndo" : "nothingToRedo");
      const open = code.now();
      const run = async (force: boolean) => {
        let last = -1;
        for (const w of plan.writes) {
          try {
            const etag = force ? (await api.readFile(id, w.file)).etag : w.etag;
            const result = await api.writeFile(id, w.file, w.text, etag);
            last = result.version;
            followCode(id, w.file, w.text, result.etag);
          } catch (e) {
            if (!isConflict(e)) return say("undoFailed", "error", messageOf(e));
            question.set({
              kind: "undo-conflict",
              file: w.file,
              useDisk() {
                question.set(null);
                keep(id, forget(historyOf(id), w.file));
                void sync(id);
              },
              overwrite() {
                question.set(null);
                void enqueue(() => run(true));
              },
            });
            return;
          }
        }
        keep(id, back ? undone(history.now()) : redone(history.now()));
        if (last >= 0) await shownAfterWrite(id, last);
      };
      if (open && open.text !== open.disk && plan.writes.some((w) => w.file === open.path)) {
        afterUnsaved([open.path], () => void enqueue(() => run(false)), () => {});
        return;
      }
      await run(false);
    });
  }

  // ---- The code pane ----

  const codeKey = (id: string, path: string) => `${id}:${path}`;
  const syncDirty = (id: string | null) => {
    const prefix = id ? `${id}:` : null;
    const next = new Set<string>();
    if (prefix) {
      for (const [k, f] of codes) if (k.startsWith(prefix) && f.text !== f.disk) next.add(f.path);
    }
    const prev = dirtyFiles.now();
    if (prev.size !== next.size || [...next].some((p) => !prev.has(p))) dirtyFiles.set(next);
  };
  const setCode = (next: CodeFile | null) => {
    const id = currentId.now();
    if (id && next) codes.set(codeKey(id, next.path), next);
    code.set(next);
    syncDirty(id);
  };
  /** A file the studio wrote itself: the pane shows the new text when it had no edits of its own. */
  function followCode(id: string, path: string, text: string, etag: string): void {
    const known = codes.get(codeKey(id, path));
    if (!known) return;
    const next = known.text === known.disk ? { ...known, text, disk: text, etag, outside: null } : { ...known, outside: { text, etag } };
    codes.set(codeKey(id, path), next);
    if (currentId.now() === id) {
      if (code.now()?.path === path) code.set(next);
      syncDirty(id);
    }
  }
  async function openFile(path: string, at?: { line: number; column: number }): Promise<void> {
    const id = currentId.now();
    if (!id) return;
    if (!openTabs.now().includes(path)) {
      const next = [...openTabs.now(), path];
      openTabsById.set(id, next);
      openTabs.set(next);
    }
    if (code.now()?.path !== path) {
      const known = codes.get(codeKey(id, path));
      if (known) code.set(known);
      try {
        const f = await api.readFile(id, path);
        if (currentId.now() !== id || !openTabs.now().includes(path)) return;
        const latest = codes.get(codeKey(id, path));
        if (!latest || latest.text === latest.disk) setCode({ path, text: f.text, disk: f.text, etag: f.etag, outside: null });
        else setCode(f.etag === latest.etag ? latest : { ...latest, outside: { text: f.text, etag: f.etag } });
      } catch (e) {
        return say("editFailed", "error", messageOf(e));
      }
    }
    if (at) reveal.set({ ...at });
  }
  /** Closes an open code tab and activates an adjacent tab (or clears the editor if none remain). */
  function closeFile(path: string): void {
    const id = currentId.now();
    if (!id) return;
    const list = openTabs.now();
    const idx = list.indexOf(path);
    if (idx < 0) return;
    const next = list.filter((p) => p !== path);
    openTabsById.set(id, next);
    openTabs.set(next);
    if (code.now()?.path !== path) return;
    const adjacent = next[idx] ?? next[idx - 1] ?? null;
    if (adjacent) void openFile(adjacent);
    else code.set(null);
  }
  const typed = (text: string) => {
    const open = code.now();
    if (open && open.text !== text) setCode({ ...open, text });
  };
  const discard = () => {
    const open = code.now();
    if (!open) return;
    setCode(open.outside ? { path: open.path, text: open.outside.text, disk: open.outside.text, etag: open.outside.etag, outside: null } : { ...open, text: open.disk });
  };
  /** Takes the open file's text from disk, when it changed there. */
  async function readCode(paths?: readonly string[]): Promise<void> {
    const id = currentId.now();
    if (!id) return;
    for (const path of paths ?? [code.now()?.path ?? ""]) {
      if (!path) continue;
      const known = codes.get(codeKey(id, path));
      const inHistory = [...history.now().past, ...history.now().future].some((e) => e.changes.some((c) => c.file === path));
      if (!known && !inHistory) continue;
      const f = await api.readFile(id, path).catch(() => null);
      if (!f || currentId.now() !== id) continue;
      // Not what the last step left there: written by something else.
      const ends = [history.now().past.findLast((e) => e.changes.some((c) => c.file === path))?.changes.findLast((c) => c.file === path)?.afterEtag, history.now().future.find((e) => e.changes.some((c) => c.file === path))?.changes.find((c) => c.file === path)?.beforeEtag].filter(Boolean);
      if (inHistory && !ends.includes(f.etag)) keep(id, forget(history.now(), path));
      if (known && known.etag !== f.etag) followCode(id, path, f.text, f.etag);
    }
  }

  /** Writes the open file. Resolves to whether it was written. */
  function save(): Promise<boolean> {
    const id = currentId.now();
    const open = code.now();
    if (!id || !open || open.text === open.disk) return Promise.resolve(true);
    if (!local) {
      say("demo", "info", translate("demoOnly", { what: translate("demoSave") }));
      return Promise.resolve(false);
    }
    const put = (etag: string, before: { text: string; etag: string }) =>
      enqueue(async () => {
        const result = await api.writeFile(id, open.path, open.text, etag);
        keep(id, record(historyOf(id), { label: "code", changes: [{ file: open.path, before: before.text, beforeEtag: before.etag, after: open.text, afterEtag: result.etag }] }));
        const latest = codes.get(codeKey(id, open.path));
        // Typed on while it was written: that stays unsaved.
        const next: CodeFile = { path: open.path, text: latest?.text ?? open.text, disk: open.text, etag: result.etag, outside: null };
        codes.set(codeKey(id, open.path), next);
        if (currentId.now() === id) {
          if (code.now()?.path === open.path) code.set(next);
          syncDirty(id);
        }
        // The next edit waits for the scene of this text.
        void enqueue(() => shownAfterWrite(id, result.version));
        return true;
      });
    return put(open.etag, { text: open.disk, etag: open.etag }).catch((e: unknown) => {
      if (!isConflict(e)) {
        say("editFailed", "error", messageOf(e));
        return false;
      }
      return new Promise<boolean>((resolve) => {
        question.set({
          kind: "save-conflict",
          file: open.path,
          useDisk() {
            question.set(null);
            void api.readFile(id, open.path).then((f) => {
              keep(id, forget(historyOf(id), open.path));
              setCode({ path: open.path, text: f.text, disk: f.text, etag: f.etag, outside: null });
              resolve(false);
            });
          },
          overwrite() {
            question.set(null);
            void api
              .readFile(id, open.path)
              .then((f) => put(f.etag, { text: f.text, etag: f.etag }))
              .then(resolve, (again: unknown) => {
                say("editFailed", "error", messageOf(again));
                resolve(false);
              });
          },
          cancel() {
            question.set(null);
            resolve(false);
          },
        });
      });
    });
  }

  // ---- Assets and exports ----

  async function readAssets(): Promise<void> {
    const id = currentId.now();
    if (!id) return;
    const list = await api.assets(id).catch(() => null);
    if (list && currentId.now() === id) assets.set(list);
  }
  async function upload(files: readonly { name: string; data: Blob }[]): Promise<void> {
    const id = currentId.now();
    if (!id) return;
    if (!local) return say("demo", "info", translate("demoOnly", { what: translate("demoUpload") }));
    for (const f of files) {
      try {
        const asset = await api.upload(id, f.name, f.data);
        say("uploaded", "success", asset.src);
      } catch (e) {
        say("uploadFailed", "error", `${f.name}: ${messageOf(e)}`);
      }
    }
    await readAssets();
  }

  const mergeJob = (job: Partial<RenderJob> & { jobId: string }) =>
    jobs.update((list) => {
      const { type: _, ...rest } = job as Partial<RenderJob> & { jobId: string; type?: string };
      return list.some((j) => j.jobId === job.jobId) ? list.map((j) => (j.jobId === job.jobId ? { ...j, ...rest } : j)) : list;
    });
  async function startExport(request: RenderRequest): Promise<RenderJob | null> {
    const id = currentId.now();
    if (!id) return null;
    if (!local) {
      say("demo", "info", translate("demoOnly", { what: translate("demoExport") }));
      return null;
    }
    try {
      const job = await api.render(id, request);
      jobs.update((list) => [...list.filter((j) => j.jobId !== job.jobId).slice(-9), { ...job, kind: job.kind ?? request.kind, percent: job.percent ?? 0 }]);
      return job;
    } catch (e) {
      say("exportFailed", "error", messageOf(e));
      return null;
    }
  }
  const cancelExport = (job: RenderJob) => void api.cancelRender(job.id, job.jobId).catch((e: unknown) => say("exportFailed", "error", messageOf(e)));

  // ---- The server's events ----

  async function filesChanged(id: string, files: readonly string[]): Promise<void> {
    await readCode(files);
    // A change that leaves the code the same (a comment) sends no new version, but moves lines.
    const turnBefore = opening;
    await new Promise((r) => setTimeout(r, 400));
    const scene = index.now();
    if (turnBefore !== opening || currentId.now() !== id || !player || !scene || queued) return;
    const stale = await Promise.all(files.map(async (f) => ({ f, etag: (await api.readFile(id, f).catch(() => null))?.etag })));
    if (scene.all.some((i) => stale.some((x) => x.f === i.node.source?.file && x.etag && i.node.source.etag && x.etag !== i.node.source.etag))) await readScene(id, player, version).catch(() => {});
  }

  function onEvent(e: StudioEvent): void {
    const mine = e.id === currentId.now();
    switch (e.type) {
      case "compositions":
        compositions.update((list) => (list.some((c) => c.id === e.composition.id) ? list.map((c) => (c.id === e.composition.id ? e.composition : c)) : [...list, e.composition]));
        return;
      case "reload": {
        compositions.update((list) => list.map((c) => (c.id === e.id ? { ...c, version: e.version, url: e.url, error: null } : c)));
        const info = current();
        if (mine && info) void load(info);
        return;
      }
      case "error":
        compositions.update((list) => list.map((c) => (c.id === e.id ? { ...c, error: e.error } : c)));
        if (mine) {
          error.set(e.error);
          changed();
        }
        return;
      case "problems":
        compositions.update((list) => list.map((c) => (c.id === e.id ? { ...c, problems: e.report ?? null } : c)));
        if (mine) report.set(e.report ?? null);
        return;
      case "files":
        // After the write in progress: the studio's own files are announced too.
        if (mine) void queue.then(() => filesChanged(e.id, e.files));
        return;
      case "assets":
        if (mine) void readAssets();
        return;
      case "render-progress":
        mergeJob(e);
        return;
      case "render-done":
        mergeJob(e);
        if (e.status === "done") say("exportDone", "success", e.output);
        else if (e.status === "cancelled") say("exportCancelled");
        else say("exportFailed", "error", e.error?.message);
        return;
      default:
    }
  }

  /** Opens a composition: its player, its file in the code pane, its assets. */
  async function open(id: string): Promise<void> {
    const info = compositions.now().find((c) => c.id === id);
    if (!info || currentId.now() === id) return;
    commit();
    pause();
    const before = currentId.now();
    if (before) histories.set(before, history.now());
    opening++;
    player?.close();
    player = null;
    version = -1;
    sceneVersion = -1;
    draft = null;
    currentId.set(id);
    history.set(histories.get(id) ?? emptyHistory);
    selected.set(null);
    live.set(new Map());
    hiddenOverrides.set(new Map());
    index.set(null);
    config.set(null);
    frame.set(0);
    error.set(info.error);
    report.set(info.problems);
    assets.set([]);
    code.set(null);
    const savedTabs = openTabsById.get(id);
    const initialTabs = savedTabs ?? [...new Set([info.entry, ...info.data])];
    openTabsById.set(id, initialTabs);
    openTabs.set(initialTabs);
    const firstFile = initialTabs.includes(info.entry) ? info.entry : (initialTabs[0] ?? null);
    syncDirty(id);
    changed();
    await Promise.all([
      info.version > 0 ? load(info) : Promise.resolve(loading.set(false)),
      firstFile ? openFile(firstFile) : Promise.resolve(),
      readAssets(),
    ]);
  }

  /** Creates a new composition on the server, refreshes the list, opens it, and shows a toast. */
  async function createComposition(request: CreateCompositionRequest): Promise<CompositionInfo | null> {
    if (!local) {
      say("demo", "info", translate("demoOnly", { what: translate("demoCreate") }));
      return null;
    }
    const created = await api.createComposition(request);
    const list = await api.compositions();
    compositions.set(list);
    await open(created.id);
    say("created", "success", created.name);
    return created;
  }

  let stopEvents: (() => void) | null = null;
  /** Reads the compositions, opens one (by name or the first) and follows the server. */
  async function start(name?: string): Promise<void> {
    let connected = false;
    stopEvents = api.events(
      onEvent,
      () => {
        const again = connected || !online.now();
        connected = true;
        online.set(true);
        const id = currentId.now();
        // Events sent while the connection was down are lost: read what is there now.
        if (again && id) void sync(id);
      },
      () => online.set(false),
    );
    const list = await api.compositions();
    compositions.set(list);
    const first = list.find((c) => c.name === name) ?? list[0];
    if (first) await open(first.id);
    else loading.set(false);
  }
  function stop(): void {
    stopEvents?.();
    pause();
    player?.close();
    player = null;
  }

  return {
    /** Whether a server is behind the studio: false in the static demo. */
    local,
    compositions: compositions as Cell<readonly CompositionInfo[]>,
    currentId,
    current,
    config,
    index,
    frame,
    playing,
    loop,
    selected,
    error,
    report,
    loading,
    online,
    live,
    hiddenOverrides: hiddenOverrides as Cell<ReadonlyMap<string, boolean>>,
    history,
    busy,
    code,
    openTabs: openTabs as Cell<readonly string[]>,
    dirtyFiles: dirtyFiles as Cell<ReadonlySet<string>>,
    reveal,
    assets,
    jobs,
    question,
    notice,
    fps,
    start,
    stop,
    open,
    createComposition,
    play,
    pause,
    toggle: () => (playing.now() ? pause() : play()),
    seek,
    step,
    select: (key: string | null) => {
      if (draft && draft.key !== key) commit();
      selected.set(key);
    },
    preview,
    nudge,
    commit,
    cancelDraft,
    setProps,
    setSpan,
    setTiming,
    setAudio,
    setConfig,
    addNode,
    addAudio,
    remove,
    undo: () => travel(true),
    redo: () => travel(false),
    openFile,
    closeFile,
    typed,
    discard,
    save,
    upload,
    startExport,
    cancelExport,
    say,
    /** Resolves once every edit so far is written and shown (tests wait on it). */
    idle: async () => {
      let seen: Promise<unknown>;
      do {
        seen = queue;
        await seen;
      } while (seen !== queue);
    },
    frames: () => player?.frames() ?? 0,
  };
}

/** Props the player has no use for: they are only in the source. */
const NOT_DRAWN = new Set(["name", "from", "durationInFrames"]);

export { ApiError };
