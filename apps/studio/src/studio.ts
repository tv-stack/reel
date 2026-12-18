// The studio's state and everything it does: which composition is open, its player and playback, the
// selection, edits (shown live in the player, then written to the source once), undo and redo, the
// code pane's text, exports. The panels read the cells and call the methods; nothing here draws.
import { ApiError, isConflict, type Etags, type StudioApi } from "./api/client.ts";
import type { Asset, CheckReport, CompositionInfo, CreateCompositionRequest, EasingSpec, KeyframeTrack, PatchOp, PatchResult, PropBinding, ReelProblem, RenderJob, RenderRequest, SceneNode, SourceTarget, StudioConfig, StudioEvent } from "./api/types.ts";
import { cell, isBoolean, isNumber, stored, type Cell } from "./lib/cell.ts";
import { emptyHistory, forget, record, redone, redoPlan, undone, undoPlan, type FileChange, type History } from "./model/history.ts";
import { clipLocks, dragLocks, groupWrites } from "./model/props.ts";
import { callFrame, itemAtLine, valueAt, type KeyframeRef } from "./model/keyframes.ts";
import { buildTracks, indexScene, matchItems, mergeSnapshot, type Clip, type Item, type SceneIndex } from "./model/scene.ts";
import { alignRects, type AlignOp } from "./model/stage.ts";
import { audioProps, clamp, splitAudioProps, splitSpan, stepFrame, type MarkerColor, type Span, type TimelineMarker } from "./model/time.ts";
import { t as translate } from "./i18n/index.ts";
import { aiSites, buildPrompt, siteLink, type AiSite } from "./model/ai.ts";
import { changedInputs, inputRows, type InputValue } from "./model/inputs.ts";
import { presetById, presetCode, uniqueName } from "./model/presets.ts";
import type { AudioEngine, WaveformData } from "./player/audio.ts";
import type { ProjectsApi, ProjectSummary } from "./api/projects.ts";
import type { PulledProject } from "./lib/github.ts";
import { galleryRepo, rawUrl, readIndex, type GalleryEntry } from "./lib/gallery.ts";
import type { openPlayer as OpenPlayer, Player } from "./player/bridge.ts";
import type { PreviewView } from "./api/types.ts";
import { covers, sameView, wholeView } from "../../../packages/reel/src/shared/view.ts";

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
export type NoticeKey = "projectRemoved" | "projectRenamed" | "projectFailed" | "promptCopied" | "pasteInChat" | "inputsSaved" | "saved" | "created" | "editFailed" | "undoFailed" | "exportDone" | "exportFailed" | "exportCancelled" | "uploaded" | "uploadFailed" | "offline" | "nothingToUndo" | "nothingToRedo" | "fixErrorFirst" | "copied" | "demo" | "formatFailed" | "cannotSplit" | "trackLocked";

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
  /** Draws a frame's pixels in the preview: `view`, the part of the video they hold. It owns the bitmap. */
  show(bitmap: ImageBitmap, view?: PreviewView): void;
  /** Optional Web Audio engine for synced preview playback and waveform extraction. */
  audio?: AudioEngine;
  /** Milliseconds, and a callback before the next frame: the page's clock, or a test's. */
  now?: () => number;
  nextFrame?: (callback: () => void) => void;
  /** False in the static demo: nothing is saved, uploaded or exported, and each says so. Default true. */
  local?: boolean;
  /** The AI chat sites the Ask AI panel offers. Default `DEFAULT_AI_SITES` (model/ai.ts). */
  aiSites?: readonly AiSite[];
  /** Opens an address in a new tab (the page's `window.open`, or a test's). */
  openUrl?: (href: string) => void;
  /** Puts text on the clipboard (the page's, or a test's). */
  copyText?: (text: string) => Promise<void>;
  /** Projects kept by the backend itself (the static studio's browser projects). */
  projects?: ProjectsApi;
  /** Hands a file to the user (a download). */
  download?: (name: string, blob: Blob) => void;
  /** The preview quality a first visit starts on (a small screen: half). Default full. */
  defaultPreviewQuality?: PreviewQuality;
  /** The gallery's repository, `owner/repo` (and `#branch`); `vie-stack/reel-gallery` by default. */
  gallery?: string;
  /** Fetches for the GitHub import and the gallery (the page's `fetch`, or a test's). */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
}

/** How long an edit made by steps (arrow keys, typing in a field) waits for the next one before it is written. */
const IDLE = 450;
/** How long to wait for the player to show an edit before the next one goes on anyway. */
const SETTLE = 8000;

export type Studio = ReturnType<typeof createStudio>;

/** The share of the video's pixels the preview draws: full, half or a quarter (in each direction). */
export type PreviewQuality = 1 | 0.5 | 0.25;
export const PREVIEW_QUALITIES: readonly PreviewQuality[] = [1, 0.5, 0.25];
export const isPreviewQuality = (v: unknown): v is PreviewQuality => v === 1 || v === 0.5 || v === 0.25;

export function createStudio(o: StudioOptions) {
  const { api, audio } = o;
  const local = o.local ?? true;
  const sites = aiSites(o.aiSites);
  const openUrl = o.openUrl ?? ((href: string) => void globalThis.open?.(href, "_blank", "noopener"));
  const copyText = o.copyText ?? ((text: string) => navigator.clipboard.writeText(text));
  const now = o.now ?? (() => performance.now());
  const nextFrame = o.nextFrame ?? ((f: () => void) => void requestAnimationFrame(f));

  const compositions = cell<readonly CompositionInfo[]>([]);
  const currentId = cell<string | null>(null);
  const config = cell<StudioConfig | null>(null);
  const index = cell<SceneIndex | null>(null);
  const frame = cell(0);
  const playing = cell(false);
  const loop = stored("reel-studio.loop", true, isBoolean);
  const safeArea = stored("reel-studio.safeArea", false, isBoolean);
  /** The share of the video's pixels the player draws (1, 1/2, 1/4): lower is lighter on heavy compositions. */
  const previewQuality = stored<PreviewQuality>("reel-studio.previewQuality", o.defaultPreviewQuality ?? 1, isPreviewQuality);
  const volume = stored("reel-studio.volume", 1, isNumber);
  const muted = stored("reel-studio.muted", false, isBoolean);
  audio?.setMaster(clamp(volume.now(), 0, 1), muted.now());
  /** The primary selected item's key, or an audio clip's (`audio:0`). */
  const selected = cell<string | null>(null);
  /** All selected keys (supports Shift+Click multi-select on Stage and Layers). */
  const selection = cell<readonly string[]>([]);
  /** The version's own error: it does not build, start or draw. The last good picture stays. */
  const error = cell<ReelProblem | null>(null);
  const report = cell<CheckReport | null>(null);
  const loading = cell(true);
  const online = cell(true);
  /** Values being edited, by item key: what the fields show until the scene has them. */
  const live = cell<ReadonlyMap<string, Record<string, unknown>>>(new Map());
  /** Per-node preview visibility overrides for multi-node helper children (`sharedSourceCount > 1`). */
  const hiddenOverrides = cell<ReadonlyMap<string, boolean>>(new Map());
  /** Track keys currently locked in the timeline (prevents dragging/trimming/moving/splitting). */
  const lockedTracks = cell<ReadonlySet<string>>(new Set());
  /** Track keys currently muted in the timeline (silences audio tracks or hides layer tracks in preview). */
  const mutedTracks = cell<ReadonlySet<string>>(new Set());
  /** Named/colored cue markers on the timeline ruler for the open composition. */
  const markers = cell<readonly TimelineMarker[]>([]);
  /** Decoded waveform peaks keyed by audio track `src`. */
  const waveforms = cell<ReadonlyMap<string, WaveformData>>(new Map());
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
  /** Timeline rows open to show their keyframe tracks, by track key. */
  const expanded = cell<ReadonlySet<string>>(new Set());
  /** The keyframe picked on the timeline: the inspector edits its frame, its value and its track's easing. */
  const keyframe = cell<KeyframeRef | null>(null);
  /** Input props being tried in the preview (by name), before they are saved as the defaults. */
  const inputs = cell<Readonly<Record<string, InputValue>>>({});

  const inputsById = new Map<string, Readonly<Record<string, InputValue>>>();
  const histories = new Map<string, History>();
  const codes = new Map<string, CodeFile>();
  const openTabsById = new Map<string, readonly string[]>();
  const lockedTracksById = new Map<string, ReadonlySet<string>>();
  const mutedTracksById = new Map<string, ReadonlySet<string>>();
  const markersById = new Map<string, readonly TimelineMarker[]>();
  let nextMarkerId = 1;
  let player: Player | null = null;
  /** The view the preview last asked for (null: the whole video at the preview's quality), and what the player was sent. */
  let wantedView: PreviewView | null = null;
  let sentView: PreviewView | null = null;
  /** What the player draws now, as its frames tell. */
  let drawnView: PreviewView | null = null;
  /** The version the player shows, and the one being opened. */
  let version = -1;
  let opening = 0;
  let sceneVersion = -1;

  const markerStorageKey = (comp: CompositionInfo | null) => (comp ? `reel-studio.markers.${comp.name}` : null);
  const loadMarkersFor = (comp: CompositionInfo): readonly TimelineMarker[] => {
    const cached = markersById.get(comp.id);
    if (cached) return cached;
    const key = markerStorageKey(comp);
    if (key) {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter(
              (m): m is TimelineMarker =>
                !!m && typeof m === "object" && typeof m.id === "string" && typeof m.frame === "number" && typeof m.label === "string" && typeof m.color === "string",
            );
            markersById.set(comp.id, valid);
            return valid;
          }
        }
      } catch {
        // Ignore storage errors.
      }
    }
    return [];
  };
  const saveMarkers = (next: readonly TimelineMarker[]) => {
    const id = currentId.now();
    const comp = current();
    if (id) markersById.set(id, next);
    markers.set(next);
    const key = markerStorageKey(comp);
    if (key) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(next));
      } catch {
        // Ignore storage errors.
      }
    }
  };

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
  /** Audio track indices currently muted via timeline track mute buttons. */
  const mutedAudioIndices = (scene: SceneIndex | null): Set<number> => {
    const out = new Set<number>();
    const mutedSet = mutedTracks.now();
    if (!scene || !mutedSet.size) return out;
    for (const track of buildTracks(scene)) {
      if (track.kind !== "audio" || !mutedSet.has(track.key)) continue;
      for (const clip of track.clips) if (clip.audioIndex >= 0) out.add(clip.audioIndex);
    }
    return out;
  };
  /** Node IDs belonging to muted layer tracks (hidden in preview without editing source). */
  const mutedLayerNodeIds = (scene: SceneIndex | null): Set<number> => {
    const out = new Set<number>();
    const mutedSet = mutedTracks.now();
    if (!scene || !mutedSet.size) return out;
    for (const track of buildTracks(scene)) {
      if (track.kind !== "layer" || !mutedSet.has(track.key)) continue;
      for (const clip of track.clips) if (clip.item) out.add(clip.item.node.id);
    }
    return out;
  };
  /** Whether `itemKey` (or an ancestor sequence/layer track containing it) is locked on the timeline. */
  const isItemLocked = (itemKey: string, scene: SceneIndex | null = index.now()): boolean => {
    const locked = lockedTracks.now();
    if (!scene || !locked.size) return false;
    for (const track of buildTracks(scene)) {
      if (!locked.has(track.key)) continue;
      for (const clip of track.clips) {
        if (clip.key === itemKey || (!itemKey.startsWith("audio:") && itemKey.startsWith(`${clip.key}.`))) return true;
      }
    }
    return false;
  };
  /** Applies active per-node visibility overrides + muted layer track overrides to `target`. */
  const applyPreviewOverrides = (target: Player | null, scene: SceneIndex | null) => {
    if (!target || !scene) return;
    const byId = new Map<number, boolean>();
    for (const [k, hidden] of hiddenOverrides.now()) {
      const item = scene.byKey.get(k);
      if (item) byId.set(item.node.id, hidden);
    }
    for (const id of mutedLayerNodeIds(scene)) byId.set(id, true);
    if (!byId.size) return;
    target.override([...byId.entries()].map(([nodeId, hidden]) => ({ nodeId, props: { hidden } })));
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
        onFrame(bitmap, at, part) {
          if (stale() && !shown) {
            // Another composition opened before this one drew: let the wait for its first frame
            // end, so this load (and a create or import waiting on it) finishes.
            first?.();
            first = null;
            return bitmap.close();
          }
          if (player !== opened && shown) return bitmap.close();
          if (!shown) {
            shown = true;
            player?.close();
            player = opened;
            version = info.version;
            // A new player draws the whole video: it draws the preview's view again.
            sentView = null;
            if (wantedView) sendView(wantedView);
          }
          drawnView = part ?? null;
          if (grabs.length) for (const grab of grabs.splice(0)) if (!grab(bitmap, part)) grabs.push(grab);
          o.show(bitmap, part);
          meter(at);
          first?.();
          first = null;
        },
        onError(problem) {
          if (!stale()) void reportError(info.id, problem);
          first?.();
          first = null;
        },
      }, { scale: previewQuality.now(), ...triedProps() });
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
      const remapKey = (k: string): string | null =>
        k.startsWith("audio:") ? (Number(k.slice(6)) < scene.audioTracks.length ? k : null) : (moved.get(k) ?? null);
      const prevSel = selection.now();
      const nextSel = [...new Set(prevSel.map(remapKey).filter((k): k is string => k !== null))];
      const key = selected.now();
      const nextPrimary = key ? (remapKey(key) ?? nextSel.at(-1) ?? null) : null;
      selected.set(nextPrimary);
      selection.set(nextSel.length ? nextSel : nextPrimary ? [nextPrimary] : []);
      const picked = keyframe.now();
      const pickedKey = picked ? remapKey(picked.key) : null;
      const still = picked && pickedKey ? after.byKey.get(pickedKey)?.node.source?.keyframes?.find((k) => k.prop === picked.prop)?.keyframes[picked.index] : undefined;
      keyframe.set(picked && pickedKey && still && pickedKey === nextPrimary ? { ...picked, key: pickedKey } : null);
      if (draft) {
        const remappedItems = new Map<string, Record<string, unknown>>();
        for (const [k, props] of draft.items) {
          const mapped = remapKey(k) ?? k;
          remappedItems.set(mapped, props);
        }
        draft = { ...draft, items: remappedItems };
      }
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
      live.set(new Map(draft ? [...draft.items.entries()] : []));
      if (draft) {
        const overrides: { nodeId: number; props: Record<string, unknown> }[] = [];
        for (const [k, props] of draft.items) {
          const item = after.byKey.get(k);
          if (item) overrides.push({ nodeId: item.node.id, props });
        }
        if (overrides.length) from.override(overrides);
      }
    }
    applyPreviewOverrides(from, after);
    sceneVersion = at;
    index.set(after);
    const info = current();
    if (info && audio && scene.audioTracks.length) {
      audio.prepare(scene.audioTracks, info.url, (src, data) => {
        if (currentId.now() !== id) return;
        waveforms.update((m) => (m.get(src) === data ? m : new Map(m).set(src, data)));
      });
    }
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

  const startAudioAt = (atFrame: number) => {
    const c = config.now();
    const info = current();
    const scene = index.now();
    if (!audio || !c || !info || !scene) return;
    audio.play(scene.scene.audioTracks, info.url, atFrame, c.fps, c.durationInFrames, mutedAudioIndices(scene));
  };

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
      startAudioAt(at);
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
    startAudioAt(startedFrom);
    nextFrame(() => tick(mine));
  }
  function pause() {
    if (!playing.now()) return;
    playing.set(false);
    turn++;
    audio?.stop();
    void refresh();
  }
  function seek(at: number, opts?: { scrub?: boolean }) {
    const c = config.now();
    if (!c) return;
    const next = clamp(Math.round(at), 0, c.durationInFrames - 1);
    if (playing.now()) {
      startedFrom = next;
      startedAt = now();
      startAudioAt(next);
    }
    if (next === frame.now()) return;
    show(next);
    if (!playing.now()) {
      if (opts?.scrub && audio) {
        const info = current();
        const scene = index.now();
        if (info && scene) audio.scrub(scene.scene.audioTracks, info.url, next, c.fps, mutedAudioIndices(scene));
      }
      refreshSoon();
    }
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
      applyPreviewOverrides(player, index.now());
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

  /** The edit in progress (one or more items): shown in the player now, written by `commit`. */
  let draft: { items: Map<string, Record<string, unknown>>; label: string } | null = null;
  let draftTimer: ReturnType<typeof setTimeout> | undefined;

  /** Shows new props for one or more items without writing them: a drag, resize, slider, typing. */
  function previewMany(entries: readonly { key: string; props: Record<string, unknown> }[], label: string): void {
    const scene = index.now();
    if (!scene || !entries.length) return;
    const nextKeys = new Set(entries.map((e) => e.key));
    if (draft && (draft.items.size !== nextKeys.size || [...draft.items.keys()].some((k) => !nextKeys.has(k)))) {
      commit();
    }
    clearTimeout(draftTimer);
    const items = new Map<string, Record<string, unknown>>(draft?.items);
    const overrides: { nodeId: number; props: Record<string, unknown> }[] = [];
    let any = false;
    for (const entry of entries) {
      const item = scene.byKey.get(entry.key);
      if (!item) continue;
      any = true;
      const merged = { ...items.get(entry.key), ...entry.props };
      items.set(entry.key, merged);
      const drawn = Object.fromEntries(Object.entries(merged).filter(([k]) => !NOT_DRAWN.has(k)));
      if (Object.keys(drawn).length) overrides.push({ nodeId: item.node.id, props: drawn });
    }
    if (!any) return;
    draft = { items, label };
    live.update((m) => {
      const copy = new Map(m);
      for (const entry of entries) copy.set(entry.key, { ...copy.get(entry.key), ...entry.props });
      return copy;
    });
    if (overrides.length) player?.override(overrides);
  }
  /** Shows new props of an item without writing them: a drag, a slider, typing. */
  function preview(key: string, props: Record<string, unknown>, label: string): void {
    previewMany([{ key, props }], label);
  }
  /** `previewMany`, then one write once no other step follows for a moment. */
  function nudgeMany(entries: readonly { key: string; props: Record<string, unknown> }[], label: string): void {
    previewMany(entries, label);
    draftTimer = setTimeout(commit, IDLE);
  }
  /** `preview`, then one write once no other step follows for a moment. */
  function nudge(key: string, props: Record<string, unknown>, label: string): void {
    nudgeMany([{ key, props }], label);
  }
  /** Sorts same-file source-target steps bottom-to-top so earlier edits never shift line numbers of later ones. */
  const orderSteps = (steps: Step[]): Step[] =>
    steps.toSorted((a, b) => {
      const aData = a.etags.dataEtag ? 0 : 1;
      const bData = b.etags.dataEtag ? 0 : 1;
      if (aData !== bData) return aData - bData;
      const aTarget = "target" in a.op ? a.op.target : null;
      const bTarget = "target" in b.op ? b.op.target : null;
      if (aTarget && bTarget && aTarget.file === bTarget.file) {
        return bTarget.line - aTarget.line || bTarget.column - aTarget.column;
      }
      return 0;
    });
  /** Writes the edit in progress (single or multi-item), in one atomic undo step. */
  function commit(): void {
    clearTimeout(draftTimer);
    const d = draft;
    draft = null;
    if (!d || !d.items.size) return;
    const entries = [...d.items.entries()];
    if (entries.length === 1) {
      const [key, props] = entries[0]!;
      edit(d.label, key, (item) => (item ? propSteps(item.node, props) : []));
      return;
    }
    const baseScene = index.now();
    if (!baseScene) return;
    edit(d.label, null, (_, latest) => {
      const moved = latest === baseScene ? null : matchItems(baseScene.all, latest.all);
      const allSteps: Step[] = [];
      for (const [k, props] of entries) {
        const mapped = moved ? (moved.get(k) ?? null) : k;
        const item = mapped ? latest.byKey.get(mapped) : null;
        if (item) allSteps.push(...propSteps(item.node, props));
      }
      return orderSteps(allSteps);
    });
  }
  /** Takes the edit in progress back. */
  function cancelDraft(): void {
    clearTimeout(draftTimer);
    if (!draft) return;
    draft = null;
    live.set(new Map());
    player?.clear();
    applyPreviewOverrides(player, index.now());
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

  /** Writes props of multiple items in a single atomic undo step. */
  function setManyProps(entries: readonly { key: string; props: Record<string, unknown> }[], label: string): void {
    if (!entries.length) return;
    previewMany(entries, label);
    commit();
  }

  /** Aligns all selected movable layers (relative to stage for 1 layer, or selection bounds for 2+). */
  function alignSelected(op: AlignOp): void {
    const scene = index.now();
    const cfg = config.now();
    if (!scene || !cfg) return;
    const keys = selection.now().length ? selection.now() : selected.now() ? [selected.now()!] : [];
    const items = keys
      .map((k) => scene.byKey.get(k))
      .filter((item): item is Item => !!item && item.kind !== "sequence" && item.kind !== "cover" && !isItemLocked(item.key, scene));
    if (!items.length) return;
    const rects = items.map((item) => {
      const r = item.node.screenRect;
      const cur = live.now().get(item.key);
      const k = item.node.worldScale / (item.node.props.scale || 1) || 1;
      const dx = typeof cur?.x === "number" ? (cur.x - item.node.props.x) * k : 0;
      const dy = typeof cur?.y === "number" ? (cur.y - item.node.props.y) * k : 0;
      return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
    });
    const deltas = alignRects(rects, { width: cfg.width, height: cfg.height }, op);
    const entries: { key: string; props: Record<string, unknown> }[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const d = deltas[i]!;
      const locks = dragLocks(item.node, !!item.parent?.node.props.layout);
      const k = item.node.worldScale / (item.node.props.scale || 1) || 1;
      const cur = live.now().get(item.key);
      const baseX = typeof cur?.x === "number" ? cur.x : item.node.props.x;
      const baseY = typeof cur?.y === "number" ? cur.y : item.node.props.y;
      const nextProps: Record<string, unknown> = {};
      if (Math.abs(d.dx) >= 0.5 && !locks.x) nextProps.x = Math.round(baseX + d.dx / k);
      if (Math.abs(d.dy) >= 0.5 && !locks.y) nextProps.y = Math.round(baseY + d.dy / k);
      if (Object.keys(nextProps).length) entries.push({ key: item.key, props: nextProps });
    }
    if (!entries.length) return;
    const label = translate("edit_align", {
      what: items.length === 1 ? items[0]!.node.label : translate("selectedCount", { count: items.length }),
    });
    setManyProps(entries, label);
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
        if (all.length > count) select(all.findLast((i) => i.node.meta.name === name || i.node.source?.variableName === name)?.key ?? selected.now());
      },
    );
  }

  function remove(key: string, label: string): void {
    removeMany([key], label);
  }

  function removeMany(keys: readonly string[], label: string): void {
    const unique = [...new Set(keys)];
    if (!unique.length) return;
    if (unique.length === 1 && unique[0]!.startsWith("audio:")) {
      const key = unique[0]!;
      const at = Number(key.slice(6));
      edit(
        label,
        key,
        (_, scene) => {
          const s = scene.scene.audioTracks[at]?.source;
          return s ? [{ op: { op: "deleteAudio", file: s.file, index: s.index }, etags: { etag: s.etag }, file: s.file }] : [];
        },
        () => {
          selected.set(null);
          selection.set([]);
        },
      );
      return;
    }
    if (unique.length === 1) {
      const key = unique[0]!;
      edit(label, key, (item) => {
        const t = item && targetOf(item.node);
        return t ? [{ op: { op: "deleteNode", target: t.target }, etags: t.etags, file: t.file }] : [];
      });
      return;
    }
    const baseScene = index.now();
    if (!baseScene) return;
    edit(
      label,
      null,
      (_, latest) => {
        const moved = latest === baseScene ? null : matchItems(baseScene.all, latest.all);
        const steps: Step[] = [];
        const audioIndices: number[] = [];
        for (const k of unique) {
          if (k.startsWith("audio:")) {
            audioIndices.push(Number(k.slice(6)));
            continue;
          }
          const mapped = moved ? (moved.get(k) ?? null) : k;
          const item = mapped ? latest.byKey.get(mapped) : null;
          const t = item && targetOf(item.node);
          if (t) steps.push({ op: { op: "deleteNode", target: t.target }, etags: t.etags, file: t.file });
        }
        for (const at of audioIndices.toSorted((a, b) => b - a)) {
          const s = latest.scene.audioTracks[at]?.source;
          if (s) steps.push({ op: { op: "deleteAudio", file: s.file, index: s.index }, etags: { etag: s.etag }, file: s.file });
        }
        return orderSteps(steps);
      },
      () => {
        selected.set(null);
        selection.set([]);
      },
    );
  }

  /** Whether the clip `key` (default: selected) can be split cleanly at frame `at` (default: playhead). */
  function canSplit(key: string | null = selected.now(), at: number = frame.now()): boolean {
    const scene = index.now();
    const cfg = config.now();
    if (!key || !scene || !cfg) return false;
    if (isItemLocked(key, scene)) return false;
    const clip = buildTracks(scene)
      .flatMap((tr) => tr.clips)
      .find((c) => c.key === key);
    if (!clip) return false;
    if (!splitSpan(clip.span, at)) return false;
    if (clip.audio) {
      const locks = clipLocks(clip);
      return !!clip.audio.source && locks.from === null && locks.duration === null;
    }
    if (clip.kind !== "sequence" || !clip.item) return false;
    const src = clip.item.node.source;
    if (!src || (src.syntax !== "stage-sequence" && src.syntax !== "jsx-sequence")) return false;
    const locks = clipLocks(clip);
    const isSeries = src.tagName === "Series.Sequence" || src.tagName === "TransitionSeries.Sequence";
    return locks.duration === null && (isSeries || locks.from === null);
  }

  /** Splits a selected sequence or audio clip at frame `at` (default: playhead) in one undo step. */
  function splitClip(key: string | null = selected.now(), at: number = frame.now()): void {
    const scene = index.now();
    const cfg = config.now();
    if (!key || !scene || !cfg) return;
    if (isItemLocked(key, scene)) return say("trackLocked", "info");
    const clip = buildTracks(scene)
      .flatMap((tr) => tr.clips)
      .find((c) => c.key === key);
    if (!clip || !canSplit(key, at)) return say("cannotSplit", "info");
    const cut = Math.round(at);
    const label = translate("edit_split", { name: clip.label });
    if (clip.audio) {
      const idx = clip.audioIndex;
      const parts = splitAudioProps(clip.span, cut, clip.audio, cfg.fps);
      if (!parts) return say("cannotSplit", "info");
      edit(label, key, (_, latest) => {
        const s = latest.scene.audioTracks[idx]?.source;
        if (!s) return [];
        return [
          { op: { op: "setAudio", file: s.file, index: s.index, props: parts.first }, etags: { etag: s.etag }, file: s.file },
          { op: { op: "addAudio", file: s.file, props: parts.second }, etags: { etag: s.etag }, file: s.file },
        ];
      });
      return;
    }
    const halves = splitSpan(clip.span, cut);
    if (!halves) return;
    const [left, right] = halves;
    edit(label, key, (item) => {
      const t = item && targetOf(item.node);
      if (!t) return [];
      return [
        {
          op: {
            op: "splitSequence",
            target: t.target,
            from: right.from - clip.origin,
            firstDuration: left.duration,
            secondDuration: right.duration,
          },
          etags: t.etags,
          file: t.file,
        },
      ];
    });
  }

  function setVolume(next: number): void {
    const clamped = clamp(Math.round(next * 100) / 100, 0, 1);
    volume.set(clamped);
    if (clamped > 0 && muted.now()) muted.set(false);
    audio?.setMaster(clamped, muted.now());
  }

  function toggleMute(): void {
    const next = !muted.now();
    muted.set(next);
    audio?.setMaster(clamp(volume.now(), 0, 1), next);
  }

  function toggleTrackLock(trackKey: string): void {
    const id = currentId.now();
    lockedTracks.update((prev) => {
      const next = new Set(prev);
      if (next.has(trackKey)) next.delete(trackKey);
      else next.add(trackKey);
      if (id) lockedTracksById.set(id, next);
      return next;
    });
  }

  function toggleTrackMute(trackKey: string): void {
    const id = currentId.now();
    const scene = index.now();
    mutedTracks.update((prev) => {
      const next = new Set(prev);
      if (next.has(trackKey)) next.delete(trackKey);
      else next.add(trackKey);
      if (id) mutedTracksById.set(id, next);
      return next;
    });
    if (!scene) return;
    audio?.setMutedTracks(mutedAudioIndices(scene));
    if (!trackKey.startsWith("a:")) {
      // Layer track mute: hide/restore layer nodes in preview without touching source files.
      player?.clear();
      applyPreviewOverrides(player, scene);
      if (draft) {
        const list: { nodeId: number; props: Record<string, unknown> }[] = [];
        for (const [k, props] of draft.items) {
          const item = scene.byKey.get(k);
          if (item) list.push({ nodeId: item.node.id, props });
        }
        if (list.length) player?.override(list);
      }
    }
  }

  function addMarker(at: number = frame.now(), label?: string, color: MarkerColor = "accent"): TimelineMarker {
    const c = config.now();
    const clamped = clamp(Math.round(at), 0, Math.max(0, (c?.durationInFrames ?? 1) - 1));
    const list = markers.now();
    const existing = list.find((m) => m.frame === clamped);
    if (existing) {
      if (label !== undefined || color !== existing.color) {
        const updated = { ...existing, ...(label !== undefined ? { label } : {}), color };
        saveMarkers(list.map((m) => (m.id === existing.id ? updated : m)));
        return updated;
      }
      return existing;
    }
    const id = `m${Date.now().toString(36)}-${nextMarkerId++}`;
    const next: TimelineMarker = { id, frame: clamped, label: label ?? `M${list.length + 1}`, color };
    saveMarkers([...list, next].toSorted((a, b) => a.frame - b.frame));
    return next;
  }

  function updateMarker(id: string, patch: Partial<Pick<TimelineMarker, "frame" | "label" | "color">>): void {
    const c = config.now();
    const maxFrame = Math.max(0, (c?.durationInFrames ?? 1) - 1);
    const list = markers.now();
    if (!list.some((m) => m.id === id)) return;
    saveMarkers(
      list
        .map((m) =>
          m.id === id
            ? {
                ...m,
                ...(patch.frame !== undefined ? { frame: clamp(Math.round(patch.frame), 0, maxFrame) } : {}),
                ...(patch.label !== undefined ? { label: patch.label } : {}),
                ...(patch.color !== undefined ? { color: patch.color } : {}),
              }
            : m,
        )
        .toSorted((a, b) => a.frame - b.frame),
    );
  }

  function removeMarker(id: string): void {
    const list = markers.now();
    if (!list.some((m) => m.id === id)) return;
    saveMarkers(list.filter((m) => m.id !== id));
  }

  function toggleMarker(at: number = frame.now()): void {
    const clamped = Math.round(at);
    const existing = markers.now().find((m) => m.frame === clamped);
    if (existing) removeMarker(existing.id);
    else addMarker(clamped);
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
  /** Draws the preview at another share of the video's pixels: the player opens again at that scale, on the same frame. */
  function setPreviewQuality(next: PreviewQuality): void {
    if (!isPreviewQuality(next) || next === previewQuality.now()) return;
    previewQuality.set(next);
    const info = current();
    if (info && info.version > 0) void load(info);
  }

  /** The address of a public file (`/poster.jpg`) as the studio page can load it: from the open composition's player folder. */
  const assetUrl = (src: string): string | null => {
    const base = current()?.url;
    if (!src) return null;
    if (/^(data|https?):/i.test(src)) return src;
    // The player's own sources (blurs as blob: URLs, SVG and video frames) live only in its page.
    if (/^[a-z][a-z\d+.-]*:/i.test(src)) return null;
    if (!base) return null;
    try {
      return new URL(src.replace(/^\/+/, ""), base).href;
    } catch {
      return null;
    }
  };

  async function open(id: string): Promise<void> {
    const info = compositions.now().find((c) => c.id === id);
    if (!info || currentId.now() === id) return;
    commit();
    pause();
    const before = currentId.now();
    if (before) {
      histories.set(before, history.now());
      inputsById.set(before, inputs.now());
    }
    inputs.set(inputsById.get(id) ?? {});
    opening++;
    player?.close();
    player = null;
    version = -1;
    sceneVersion = -1;
    draft = null;
    currentId.set(id);
    history.set(histories.get(id) ?? emptyHistory);
    selected.set(null);
    selection.set([]);
    keyframe.set(null);
    expanded.set(new Set());
    live.set(new Map());
    hiddenOverrides.set(new Map());
    lockedTracks.set(lockedTracksById.get(id) ?? new Set());
    mutedTracks.set(mutedTracksById.get(id) ?? new Set());
    markers.set(loadMarkersFor(info));
    waveforms.set(new Map());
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
    if (o.projects) projectList.set(await o.projects.list().catch(() => projectList.now()));
    await open(created.id);
    say("created", "success", created.name);
    return created;
  }

  /**
   * Makes a project of files pulled from somewhere else (a GitHub address, a gallery entry): the
   * composition with its code and data in one create (they build together), then its assets as
   * uploads, then it opens. The same for the server and the browser's projects. A taken name gets
   * a number. Throws what went wrong, for the dialog to show.
   */
  async function importProject(pulled: PulledProject): Promise<CompositionInfo> {
    if (!local) throw new Error(translate("demoOnly", { what: translate("demoCreate") }));
    const entry = pulled.files.find((f) => f.path === pulled.entry);
    if (!entry || typeof entry.data !== "string") throw new Error(`${pulled.entry} is missing`);
    const files: Record<string, string> = {};
    for (const f of pulled.files) if (f.path !== pulled.entry && typeof f.data === "string") files[f.path] = f.data;
    let created: CompositionInfo | null = null;
    for (let n = 1; !created; n++) {
      try {
        created = await api.createComposition({ name: n === 1 ? pulled.name : `${pulled.name}-${n}`, template: "code", code: entry.data, fileName: pulled.entry, files });
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "project-exists" || n >= 20) throw e;
      }
    }
    for (const f of pulled.files) if (f.path.startsWith("public/") && f.data instanceof Blob) await api.upload(created.id, f.path.slice("public/".length), f.data, true);
    compositions.set(await api.compositions());
    if (o.projects) projectList.set(await o.projects.list().catch(() => projectList.now()));
    await open(created.id);
    say("created", "success", created.name);
    return created;
  }
  /** Pulls a project from a GitHub address (a repository, a folder, a scene.ts) and opens it. */
  async function importFromGitHub(address: string): Promise<CompositionInfo> {
    const { pullGitHubProject } = await import("./lib/github.ts");
    return importProject(await pullGitHubProject(address, o.fetch));
  }

  // ---- The gallery, and sharing to it ----

  const fetcher = o.fetch ?? ((input: string, init?: RequestInit) => globalThis.fetch(input, init));
  const galleryAt = galleryRepo(o.gallery);
  /** The gallery's entries: null until read, an error's message when it could not be. */
  const galleryList = cell<readonly GalleryEntry[] | string | null>(null);
  const gallery = {
    repo: galleryAt,
    entries: galleryList as Cell<readonly GalleryEntry[] | string | null>,
    thumbnail: (e: GalleryEntry) => rawUrl(galleryAt, e.thumbnail),
    async read(): Promise<void> {
      try {
        const res = await fetcher(`${rawUrl(galleryAt, "index.json")}?t=${Math.floor(Date.now() / 60_000)}`);
        if (!res.ok) throw new Error(`${galleryAt.owner}/${galleryAt.repo}: ${res.status}`);
        galleryList.set(readIndex(await res.json()));
      } catch (e) {
        galleryList.set(messageOf(e));
      }
    },
    open: (e: GalleryEntry) => importFromGitHub(e.url),
  };
  /**
   * Frames the player sends, handed to whoever waits for the next one (a thumbnail) before the
   * preview takes it. A grab that returns false waits for the next frame (one of a part of the video).
   */
  const grabs: ((bitmap: ImageBitmap, view: PreviewView | undefined) => boolean)[] = [];
  /** Sends `view` to the player unless it draws it already. */
  function sendView(view: PreviewView): void {
    if (!player || (sentView && sameView(sentView, view))) return;
    sentView = view;
    player.view(view);
  }
  /**
   * The part of the video a zoomed preview shows (`shown`) and what to draw for it (`view`: at the
   * size it shows, times the pixel ratio), once the gesture settled. Nothing is drawn again when the
   * player draws a view that covers the part at the same scale (a pan within the spare).
   */
  function previewView(view: PreviewView, shown: { x: number; y: number; w: number; h: number }): void {
    wantedView = view;
    const held = sentView ?? drawnView;
    if (held && Math.abs(held.scale - view.scale) < 1e-6 && covers(held, shown)) return;
    sendView(view);
  }
  /** The frame at the playhead as a JPEG, `width` by `height` (covering, centered), under `maxBytes` when it can be. */
  function captureFrame(size: { width: number; height: number; maxBytes: number }): Promise<Blob | null> {
    if (!player) return Promise.resolve(null);
    const c = config.now();
    // A zoomed preview draws a part of the video: the thumbnail takes the whole of it.
    const whole = c && sentView && (sentView.w < c.width || sentView.h < c.height) ? wholeView(c.width, c.height, Math.min(1, sentView.scale)) : null;
    const shot = new Promise<Blob | null>((resolve) => {
      grabs.push((bitmap, view) => {
        if (whole && view && (view.w < whole.w || view.h < whole.h)) return false;
        const canvas = new OffscreenCanvas(size.width, size.height);
        const g = canvas.getContext("2d")!;
        const k = Math.max(size.width / bitmap.width, size.height / bitmap.height);
        const w = bitmap.width * k;
        const h = bitmap.height * k;
        g.drawImage(bitmap, (size.width - w) / 2, (size.height - h) / 2, w, h);
        void (async () => {
          for (const quality of [0.86, 0.75, 0.6, 0.45]) {
            const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
            if (blob.size <= size.maxBytes || quality === 0.45) return resolve(blob);
          }
        })().catch(() => resolve(null));
        // The preview's part again.
        if (whole && wantedView) {
          sentView = null;
          sendView(wantedView);
        }
        return true;
      });
    });
    if (whole) {
      sentView = whole;
      player.view(whole);
    } else player.draw(frame.now());
    return shot;
  }
  /** The open project as a zip a person can push to a repository: its code, data and assets, and a README. */
  async function projectZip(readme: string): Promise<{ name: string; blob: Blob } | null> {
    const info = current();
    const id = currentId.now();
    if (!info || !id) return null;
    const { readZip, writeZip } = await import("./lib/zip.ts");
    const enc = new TextEncoder();
    const files = new Map<string, Uint8Array>();
    const base = (info.name.includes("/") ? info.name.split("/").at(-2)! : info.name).replace(/\.[jt]sx?$/, "") || "project";
    if (o.projects) {
      // The browser keeps every file of the project: take them all.
      for (const f of await readZip((await o.projects.exportZip(id)).blob)) files.set(f.path, f.data);
    } else {
      // On disk: the entry, its JSON data and the modules the scene's nodes come from, and the assets.
      const sources = new Set([info.entry, ...info.data, ...(index.now()?.all ?? []).map((i) => i.node.source?.file).filter((f): f is string => !!f)]);
      for (const path of sources) {
        const file = await api.readFile(id, path).catch(() => null);
        if (file) files.set(path, enc.encode(file.text));
      }
      for (const a of assets.now()) {
        const url = assetUrl(a.src);
        const res = url ? await fetcher(url).catch(() => null) : null;
        if (res?.ok) files.set(`public/${a.src.replace(/^\/+/, "")}`, new Uint8Array(await res.arrayBuffer()));
      }
    }
    files.set("README.md", enc.encode(readme));
    return { name: `${base}.zip`, blob: await writeZip([...files].map(([path, data]) => ({ path, data }))) };
  }
  const share = {
    captureFrame,
    projectZip,
    download: (name: string, blob: Blob) => o.download?.(name, blob),
    openUrl,
  };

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
    if (o.projects) projectList.set(await o.projects.list().catch(() => []));
    const first = list.find((c) => c.name === name) ?? list[0];
    if (first) await open(first.id);
    else loading.set(false);
  }
  function stop(): void {
    stopEvents?.();
    pause();
    audio?.dispose();
    player?.close();
    player = null;
  }

  // ---- Projects kept by the backend (browser projects) ----

  /** The backend's projects, newest first: what the Projects dialog lists. */
  const projectList = cell<readonly ProjectSummary[]>([]);
  async function readProjects(): Promise<void> {
    if (!o.projects) return;
    projectList.set(await o.projects.list().catch(() => projectList.now()));
    compositions.set(await api.compositions());
  }
  /** Shows a project the backend just made (a copy, an import, a folder) and opens it. */
  async function added(info: CompositionInfo): Promise<void> {
    await readProjects();
    await open(info.id);
    say("created", "success", info.name);
  }
  /** Runs a project action, saying why it failed. */
  const attempt = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      say("projectFailed", "error", messageOf(e));
      return null;
    }
  };
  /** Leaves the open composition: nothing is shown until another opens. */
  function closeCurrent(): void {
    commit();
    pause();
    opening++;
    player?.close();
    player = null;
    version = -1;
    currentId.set(null);
    config.set(null);
    index.set(null);
    code.set(null);
    openTabs.set([]);
    assets.set([]);
    error.set(null);
    report.set(null);
    selected.set(null);
    selection.set([]);
    loading.set(false);
  }
  const projects = o.projects
    ? {
        api: o.projects,
        list: projectList as Cell<readonly ProjectSummary[]>,
        read: readProjects,
        async rename(id: string, name: string): Promise<boolean> {
          const done = await attempt(() => o.projects!.rename(id, name));
          if (done === null) return false;
          await readProjects();
          say("projectRenamed", "success", name.trim());
          return true;
        },
        async remove(id: string): Promise<void> {
          const name = compositions.now().find((c) => c.id === id)?.name;
          if ((await attempt(() => o.projects!.remove(id))) === null) return;
          histories.delete(id);
          for (const k of codes.keys()) if (k.startsWith(`${id}:`)) codes.delete(k);
          if (currentId.now() === id) closeCurrent();
          await readProjects();
          say("projectRemoved", "info", name);
          const next = compositions.now()[0];
          if (!currentId.now() && next) await open(next.id);
        },
        async download(id: string): Promise<void> {
          const zip = await attempt(() => o.projects!.exportZip(id));
          if (zip) o.download?.(zip.name, zip.blob);
        },
        async importZip(file: { name: string; data: Blob }): Promise<void> {
          const info = await attempt(() => o.projects!.importZip(file.data, file.name.replace(/\.zip$/i, "")));
          if (info) await added(info);
        },
        async openFolder(): Promise<void> {
          const info = await attempt(() => o.projects!.openFolder());
          if (info) await added(info);
        },
        async copyExample(id: string): Promise<void> {
          const info = await attempt(() => o.projects!.copyExample(id));
          if (info) await added(info);
        },
      }
    : null;

  function select(key: string | null, opts?: { toggle?: boolean }): void {
    if (keyframe.now()?.key !== key || opts?.toggle) keyframe.set(null);
    if (opts?.toggle) {
      if (!key) return;
      if (draft) commit();
      const cur = selection.now();
      const isAudio = key.startsWith("audio:");
      const compatible = cur.filter((k) => k.startsWith("audio:") === isAudio);
      const next = compatible.includes(key) ? compatible.filter((k) => k !== key) : [...compatible, key];
      selection.set(next);
      selected.set(next.includes(key) ? key : (next.at(-1) ?? null));
      return;
    }
    if (draft && (draft.items.size > 1 || (key !== null && !draft.items.has(key)))) commit();
    selected.set(key);
    selection.set(key ? [key] : []);
  }

  function selectMany(keys: readonly string[]): void {
    keyframe.set(null);
    if (draft) commit();
    const unique = [...new Set(keys)];
    selection.set(unique);
    selected.set(unique.at(-1) ?? null);
  }

  // ---- Input props ----

  /** The values tried that differ from the defaults, as the player takes them. */
  function triedProps(): { props?: Record<string, InputValue> } {
    // Before the player says what the composition takes, the values go as they are: it checks them.
    const tried = config.now() ? changedInputs(inputRows(config.now(), inputs.now())) : inputs.now();
    return Object.keys(tried).length ? { props: { ...tried } } : {};
  }
  let inputsTimer: ReturnType<typeof setTimeout> | undefined;
  /** Opens the player again with the values tried: setup runs with them, on the same frame. */
  const reloadInputs = (wait = 120) => {
    clearTimeout(inputsTimer);
    inputsTimer = setTimeout(() => {
      const info = current();
      if (info && info.version > 0) void load(info);
    }, wait);
  };
  /** Tries a value of an input prop in the preview (nothing is written). */
  function setInput(name: string, value: InputValue): void {
    if (inputs.now()[name] === value) return;
    inputs.set({ ...inputs.now(), [name]: value });
    reloadInputs();
  }
  /** Goes back to the defaults written in the code. */
  function resetInputs(): void {
    if (!Object.keys(inputs.now()).length) return;
    inputs.set({});
    reloadInputs(0);
  }
  /** Writes the values tried as the composition's default props (one undo step). */
  function saveInputs(): void {
    const info = current();
    const values = changedInputs(inputRows(config.now(), inputs.now()));
    if (!info || !Object.keys(values).length) return;
    if (!local) return say("demo", "info", translate("demoOnly", { what: translate("demoInputs") }));
    edit(
      translate("edit_inputs"),
      null,
      (_, scene) => {
        const etag = entryEtag(scene, info.entry);
        return [{ op: { op: "setDefaultProps", file: info.entry, props: values }, etags: etag ? { etag } : {}, file: info.entry }];
      },
      () => {
        inputs.set({});
        say("inputsSaved", "success");
      },
    );
  }

  // ---- Presets ----

  /** Inserts a preset at the playhead (a transition centered on it), selects its layer. One undo step. */
  function insertPreset(id: string): void {
    const info = current();
    const preset = presetById(id);
    const c = config.now();
    const scene = index.now();
    if (!info || !preset || !c || !scene) return;
    if (!local) return say("demo", "info", translate("demoOnly", { what: translate("demoPresets") }));
    const taken = scene.all.map((i) => i.node.meta.name).filter((n): n is string => !!n);
    const made = presetCode(preset, { ...c, at: frame.now(), name: uniqueName(preset.base, taken) });
    const count = scene.all.length;
    edit(
      translate("edit_preset", { name: made.name }),
      null,
      (_, latest) => {
        const etag = entryEtag(latest, info.entry);
        return [{ op: { op: "insertCode", file: info.entry, code: made.code, imports: made.imports }, etags: etag ? { etag } : {}, file: info.entry }];
      },
      () => {
        const all = index.now()?.all ?? [];
        const added = all.length > count ? all.findLast((i) => i.node.meta.name === made.name) : undefined;
        if (added) select(added.key);
        // The new layer shows where the playhead is, or from its start.
        if (frame.now() < made.from || frame.now() >= made.from + made.durationInFrames) seek(made.from + Math.floor(made.durationInFrames / 2));
      },
    );
  }

  // ---- Ask AI ----

  /** The prompt for `request`: the standard one, with the open scene's code and input props. */
  async function promptFor(request: string): Promise<string> {
    const info = current();
    const id = currentId.now();
    const c = config.now();
    let text: string | undefined;
    if (info && id) text = codes.get(codeKey(id, info.entry))?.text ?? (await api.readFile(id, info.entry).catch(() => null))?.text;
    return buildPrompt({
      request,
      ...(text ? { code: text, file: info?.entry } : {}),
      ...(c ? { config: { width: c.width, height: c.height, fps: c.fps, durationInFrames: c.durationInFrames } } : {}),
      ...(c?.props ? { props: c.props } : {}),
      ...(c?.schema ? { schema: c.schema as Record<string, unknown> } : {}),
    });
  }
  /** Copies the prompt for `request`. */
  async function copyPrompt(request: string): Promise<void> {
    try {
      await copyText(await promptFor(request));
      say("promptCopied", "success");
    } catch (e) {
      say("editFailed", "error", messageOf(e));
    }
  }
  /** Opens a chat site with the prompt: in its address when it takes one, else on the clipboard to paste. */
  async function askSite(site: AiSite, request: string): Promise<void> {
    const prompt = await promptFor(request);
    const link = siteLink(site, prompt);
    if (link.copy) {
      await copyText(prompt).catch(() => {});
      say("pasteInChat", "info", site.name);
    }
    openUrl(link.href);
  }

  // ---- Keyframes ----

  /** Picks a keyframe: its layer is selected, and the inspector shows the keyframe. */
  function selectKeyframe(ref: KeyframeRef | null): void {
    if (!ref) return keyframe.set(null);
    select(ref.key);
    keyframe.set(ref);
  }

  /** Opens or closes a timeline row's keyframe tracks. */
  function toggleExpanded(trackKey: string, force?: boolean): void {
    const next = new Set(expanded.now());
    if (force ?? !next.has(trackKey)) next.add(trackKey);
    else next.delete(trackKey);
    expanded.set(next);
  }

  /** The keyframe track of `prop` on the item with `key`. */
  const keyframeTrack = (key: string, prop: string, scene: SceneIndex | null = index.now()): { item: Item; track: KeyframeTrack } | null => {
    const item = scene?.byKey.get(key);
    const track = item?.node.source?.keyframes?.find((k) => k.prop === prop);
    return item && track ? { item, track } : null;
  };

  /** Writes a keyframe patch of a track: `plan` makes it from the track as its turn finds it. */
  function keyframeEdit(label: string, key: string, prop: string, plan: (item: Item, track: KeyframeTrack, target: SourceTarget) => PatchOp | null, after?: () => void): void {
    // The demo has no server to rewrite the code with, and the player draws only what was built.
    if (!local) return say("demo", "info", translate("demoOnly", { what: translate("demoKeyframes") }));
    if (isItemLocked(key)) return say("trackLocked", "info");
    edit(
      label,
      key,
      (item) => {
        const t = item && targetOf(item.node);
        const track = item?.node.source?.keyframes?.find((k) => k.prop === prop);
        const op = item && t && track ? plan(item, track, t.target) : null;
        return op && t ? [{ op, etags: t.etags, file: t.file }] : [];
      },
      after,
    );
  }

  /** Moves a keyframe to a frame of the video. */
  function moveKeyframe(ref: KeyframeRef, at: number): void {
    const found = keyframeTrack(ref.key, ref.prop);
    if (!found) return;
    keyframeEdit(translate("edit_keyframe", { prop: ref.prop, name: found.item.node.label }), ref.key, ref.prop, (item, track, target) => {
      const to = callFrame(item, track, at);
      return track.keyframes[ref.index] && to !== track.keyframes[ref.index]!.frame ? { op: "setKeyframe", target, prop: ref.prop, index: ref.index, frame: to } : null;
    });
  }

  /** Sets a keyframe's value. */
  function setKeyframeValue(ref: KeyframeRef, value: number): void {
    const found = keyframeTrack(ref.key, ref.prop);
    if (!found) return;
    keyframeEdit(translate("edit_keyframe", { prop: ref.prop, name: found.item.node.label }), ref.key, ref.prop, (_, track, target) =>
      track.keyframes[ref.index] && value !== track.keyframes[ref.index]!.value ? { op: "setKeyframe", target, prop: ref.prop, index: ref.index, value } : null,
    );
  }

  /** Adds a keyframe at a frame of the video (the playhead by default), with the value the track has there. */
  function addKeyframe(key: string, prop: string, at: number = frame.now(), value?: number): void {
    const found = keyframeTrack(key, prop);
    if (!found) return;
    const c = config.now();
    const own = callFrame(found.item, found.track, at);
    const v = value ?? valueAt(found.track, own, c?.fps ?? 30);
    if (v === null || found.track.keyframes.some((k) => k.frame === own)) return;
    keyframeEdit(
      translate("edit_keyframeAdd", { prop, name: found.item.node.label }),
      key,
      prop,
      (item, track, target) => ({ op: "addKeyframe", target, prop, frame: callFrame(item, track, at), value: Math.round(v * 1000) / 1000 }),
      () => {
        const added = keyframeTrack(key, prop);
        const i = added?.track.keyframes.findIndex((k) => k.frame === own) ?? -1;
        if (i >= 0) selectKeyframe({ key, prop, index: i });
      },
    );
  }

  /** Removes a keyframe (a track keeps two at least). */
  function removeKeyframe(ref: KeyframeRef): void {
    const found = keyframeTrack(ref.key, ref.prop);
    if (!found) return;
    keyframeEdit(
      translate("edit_keyframeRemove", { prop: ref.prop, name: found.item.node.label }),
      ref.key,
      ref.prop,
      (_, track, target) => (track.keyframes.length > 2 ? { op: "removeKeyframe", target, prop: ref.prop, index: ref.index } : null),
      () => keyframe.set(null),
    );
  }

  /** Sets the easing of a track (every segment of its call). */
  function setEasing(key: string, prop: string, easing: EasingSpec): void {
    const found = keyframeTrack(key, prop);
    if (!found) return;
    const at = config.now()?.fps;
    keyframeEdit(translate("edit_easing", { prop, name: found.item.node.label }), key, prop, (_, __, target) => ({ op: "setEasing", target, prop, easing, ...(at ? { fps: at } : {}) }));
  }

  /** Selects the layer a line of the code belongs to, as the caret moves there: the code keeps the focus. */
  function selectFromCode(path: string, line: number): void {
    const scene = index.now();
    if (!scene || playing.now()) return;
    const key = itemAtLine(scene, path, line, selected.now());
    if (!key || key === selected.now()) return;
    select(key);
  }

  return {
    /** Whether a backend writes the code (a server, or the browser's projects): false in the read-only demo. */
    local,
    /** Projects the backend keeps itself (the static studio's browser projects), or null. */
    projects,
    compositions: compositions as Cell<readonly CompositionInfo[]>,
    currentId,
    current,
    config,
    index,
    frame,
    playing,
    loop,
    safeArea,
    previewQuality: previewQuality as Cell<PreviewQuality>,
    setPreviewQuality,
    previewView,
    assetUrl,
    volume,
    muted,
    selected,
    selection: selection as Cell<readonly string[]>,
    error,
    report,
    loading,
    online,
    live,
    hiddenOverrides: hiddenOverrides as Cell<ReadonlyMap<string, boolean>>,
    lockedTracks: lockedTracks as Cell<ReadonlySet<string>>,
    mutedTracks: mutedTracks as Cell<ReadonlySet<string>>,
    markers: markers as Cell<readonly TimelineMarker[]>,
    waveforms: waveforms as Cell<ReadonlyMap<string, WaveformData>>,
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
    expanded: expanded as Cell<ReadonlySet<string>>,
    keyframe,
    inputs: inputs as Cell<Readonly<Record<string, InputValue>>>,
    setInput,
    resetInputs,
    saveInputs,
    insertPreset,
    aiSites: sites,
    promptFor,
    copyPrompt,
    askSite,
    start,
    stop,
    open,
    createComposition,
    importFromGitHub,
    gallery,
    share,
    play,
    pause,
    toggle: () => (playing.now() ? pause() : play()),
    seek,
    step,
    setVolume,
    toggleMute,
    select,
    selectMany,
    preview,
    previewMany,
    nudge,
    nudgeMany,
    commit,
    cancelDraft,
    setProps,
    setManyProps,
    alignSelected,
    setSpan,
    setTiming,
    setAudio,
    setConfig,
    addNode,
    addAudio,
    remove,
    removeMany,
    canSplit,
    splitClip,
    toggleTrackLock,
    toggleTrackMute,
    isItemLocked,
    addMarker,
    updateMarker,
    removeMarker,
    toggleMarker,
    selectKeyframe,
    toggleExpanded,
    moveKeyframe,
    setKeyframeValue,
    addKeyframe,
    removeKeyframe,
    setEasing,
    selectFromCode,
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
