// A studio server and a player in memory, for the tests of the controller and the panels. The
// project's scene.ts is JSON (each layer's props), so a patch is a real edit of its text with a real
// etag, and data.json holds the props a layer takes from data.
import { ApiError, type StudioApi } from "./api/client.ts";
import type { CompositionInfo, CreateCompositionRequest, EasingSpec, KeyframeTrack, PatchOp, PatchResult, PreviewView, PropBinding, RenderJob, RenderRequest, Scene, SceneSnapshot, StudioEvent } from "./api/types.ts";
import { data, literal, node, scene } from "./model/testing.ts";
import type { AudioEngine } from "./player/audio.ts";
import type { openPlayer as OpenPlayer, Player } from "./player/bridge.ts";
import { createStudio } from "./studio.ts";

/** A layer's animated props, as the fake source writes them: the frames and values of one call each. */
export type FakeKeys = Record<string, { frames: number[]; values: number[]; easing?: EasingSpec; kind?: "interpolate" | "spring"; scope?: "local" | "composition" }>;
type Source = { config?: Record<string, unknown>; audio?: { src: string; from?: number; duration?: number }[]; layers: ({ name: string; fromData?: string[]; run?: [number, number] } & Record<string, unknown>)[] };
export const FILE = "scene.ts";
export const DATA = "data.json";

const etagOf = (text: string) => {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return `e${h}`;
};
const pack = (v: unknown) => JSON.stringify(v, null, 1);

export function fakeProject(source: Source, dataFile: Record<string, unknown> = {}, extraFiles: Record<string, string> = {}, audio?: AudioEngine, options: { local?: boolean } = {}) {
  const files = new Map<string, string>([
    [FILE, pack(source)],
    [DATA, pack(dataFile)],
    ...Object.entries(extraFiles),
  ]);
  let version = 1;
  let send: (e: StudioEvent) => void = () => {};
  const patches: { op: PatchOp; etags: { etag?: string; dataEtag?: string } }[] = [];
  const renders: RenderJob[] = [];
  const renderRequests: RenderRequest[] = [];
  const drawn: number[] = [];
  const overrides: unknown[] = [];
  /** The views the preview asked the player for (a zoomed preview: the part shown, at its size). */
  const views: PreviewView[] = [];
  /** The options each player was opened with (the preview's scale). */
  const playerOptions: { scale?: number; props?: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const copied: string[] = [];
  const read = () => JSON.parse(files.get(FILE)!) as Source;
  const extraComps: CompositionInfo[] = [];
  const createdRequests: CreateCompositionRequest[] = [];
  let createError: ApiError | null = null;
  const info = (): CompositionInfo => ({ id: "0", name: "scene.ts", entry: FILE, url: "http://127.0.0.1:1/", version, error: null, data: [DATA, ...Object.keys(extraFiles)], problems: null });
  const wrote = (path: string, text: string) => {
    if (files.get(path) === text) return;
    files.set(path, text);
    version++;
    const at = version;
    queueMicrotask(() => {
      send({ type: "files", id: "0", files: [path] });
      send({ type: "reload", id: "0", version: at, url: info().url });
    });
  };
  const check = (path: string, etag: string | undefined) => {
    const now = etagOf(files.get(path)!);
    if (etag !== undefined && etag !== now) throw new ApiError("etag-mismatch", `${path} changed on disk`, 409, { etag: now });
  };
  const build = (): Scene => {
    const s = read();
    const values = JSON.parse(files.get(DATA)!) as Record<string, unknown>;
    const etag = etagOf(files.get(FILE)!);
    const layers = s.layers.map((l, i) => {
      const { name, fromData = [], run, keys, ...props } = l as typeof l & { keys?: FakeKeys };
      const bindings: Record<string, PropBinding> = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, literal(k, v)]));
      for (const k of fromData) bindings[k] = { ...data(k, values[k], `/p/${DATA}`), dataEtag: etagOf(files.get(DATA)!) };
      if (run) Object.assign(bindings, { from: literal("from", run[0]), durationInFrames: literal("durationInFrames", run[1] - run[0]) });
      const n = node(name, { props: { ...props, ...Object.fromEntries(fromData.map((k) => [k, values[k]])) }, bindings, ...(run ? { run } : {}) });
      // Each layer is on its own line; its pose (its keyframe calls) is on line 100 and after.
      const keyframes: KeyframeTrack[] = Object.entries(keys ?? {}).map(([prop, k]) => ({
        prop,
        kind: k.kind ?? "interpolate",
        line: 100 + i,
        column: 7,
        scope: k.scope ?? "composition",
        offset: 0,
        keyframes: k.frames.map((frame, j) => ({ frame, value: k.values[j] ?? null, frameEditable: k.kind !== "spring" || j === 0, valueEditable: true })),
        easing: k.easing ?? { kind: "linear" },
        wrapped: false,
        editable: k.kind !== "spring",
      }));
      return { ...n, source: { ...n.source!, line: i + 2, endLine: i + 2, etag, ...(keyframes.length ? { keyframes } : {}) } };
    });
    const tracks = (s.audio ?? []).map((a, index) => ({ ...a, src: a.src, from: a.from ?? 0, source: { file: FILE, index, etag, props: {} } }));
    const made = scene(layers, tracks as unknown as Scene["audioTracks"]);
    return { ...made, config: { ...made.config, ...s.config } };
  };

  const api: StudioApi = {
    compositions: async () => [info(), ...extraComps],
    async createComposition(request) {
      createdRequests.push(request);
      if (createError) throw createError;
      const id = String(extraComps.length + 1);
      const entryName = request.fileName?.endsWith(".tsx") ? "scene.tsx" : "scene.ts";
      const created: CompositionInfo = {
        id,
        name: `${request.name}/${entryName}`,
        entry: entryName,
        url: `http://127.0.0.1:${extraComps.length + 2}/`,
        version: 1,
        error: null,
        data: [],
        problems: null,
      };
      extraComps.push(created);
      files.set(entryName, request.code ?? pack({ config: { width: request.width ?? 1920, height: request.height ?? 1080, fps: request.fps ?? 30, durationInFrames: request.durationInFrames ?? 150, background: request.background ?? "#101014" }, layers: [] }));
      return created;
    },
    inspect: async () => build(),
    async readFile(_id, path) {
      const text = files.get(path);
      if (text === undefined) throw new ApiError("file-not-found", `no ${path}`, 404);
      return { path, text, etag: etagOf(text) };
    },
    async writeFile(_id, path, text, etag) {
      check(path, etag);
      wrote(path, text);
      return { path, etag: etagOf(text), version };
    },
    async patch(_id, op, etags): Promise<PatchResult> {
      check(FILE, etags.etag);
      const s = read();
      let path = FILE;
      let text = files.get(FILE)!;
      if (op.op === "setProps" || op.op === "setSequenceTiming" || op.op === "deleteNode") {
        const layer = s.layers[op.target.line - 2]!;
        if (op.op === "setProps" && layer.fromData?.some((k) => k in op.props)) {
          check(DATA, etags.dataEtag);
          path = DATA;
          text = pack({ ...JSON.parse(files.get(DATA)!), ...op.props });
        } else {
          if (op.op === "setProps") Object.assign(layer, op.props);
          else if (op.op === "setSequenceTiming") {
            const from = op.from ?? layer.run![0];
            layer.run = [from, from + (op.durationInFrames ?? layer.run![1] - layer.run![0])];
          } else s.layers.splice(op.target.line - 2, 1);
          text = pack(s);
        }
      } else if (op.op === "addNode") {
        s.layers.push({ name: op.name!, ...op.props });
        text = pack(s);
      } else if (op.op === "splitSequence") {
        const idx = op.target.line - 2;
        const layer = s.layers[idx]!;
        const start = layer.run![0];
        layer.run = [start, start + op.firstDuration];
        s.layers.splice(idx + 1, 0, { ...layer, name: `${layer.name}-2`, run: [op.from, op.from + op.secondDuration] });
        text = pack(s);
      } else if (op.op === "setAudio") {
        Object.assign(s.audio![op.index]!, op.props);
        text = pack(s);
      } else if (op.op === "addAudio") {
        s.audio = [...(s.audio ?? []), op.props as { src: string; from?: number; duration?: number }];
        text = pack(s);
      } else if (op.op === "deleteAudio") {
        s.audio?.splice(op.index, 1);
        text = pack(s);
      } else if (op.op === "setDefaultProps") {
        s.config = { ...s.config, props: { ...(s.config?.props as object), ...op.props } };
        text = pack(s);
      } else if (op.op === "insertCode") {
        // The preset's main layer: the first node it names.
        s.layers.push({ name: /name: "([^"]+)"/.exec(op.code)![1]!, code: op.code });
        text = pack(s);
      } else if (op.op === "setConfig") {
        s.config = { ...s.config, ...op.config };
        text = pack(s);
      } else if (op.op === "setKeyframe" || op.op === "addKeyframe" || op.op === "removeKeyframe" || op.op === "setEasing") {
        const k = (s.layers[op.target.line - 2]!.keys as FakeKeys)[op.prop]!;
        if (op.op === "setKeyframe") {
          if (op.frame !== undefined) k.frames[op.index] = op.frame;
          if (op.value !== undefined) k.values[op.index] = op.value;
        } else if (op.op === "addKeyframe") {
          const at = k.frames.findIndex((f) => f > op.frame);
          const i = at < 0 ? k.frames.length : at;
          k.frames.splice(i, 0, op.frame);
          k.values.splice(i, 0, op.value);
        } else if (op.op === "removeKeyframe") {
          k.frames.splice(op.index, 1);
          k.values.splice(op.index, 1);
        } else k.easing = op.easing;
        text = pack(s);
      }
      patches.push({ op, etags });
      const before = files.get(path)!;
      wrote(path, text);
      return { file: path, etag: etagOf(text), previousEtag: etagOf(before), changed: before !== text, version, ...(path === DATA ? { sourceEtag: etagOf(files.get(FILE)!) } : {}) };
    },
    assets: async () => [{ src: "/a.png", name: "a.png", kind: "image", mime: "image/png", size: 10, width: 40, height: 20 }],
    upload: async (_id, name) => ({ src: `/${name}`, name, kind: "image", mime: "image/png", size: 1 }),
    mapError: async (_id, e) => e,
    async render(id, request) {
      const job: RenderJob = { jobId: `j${renders.length}`, id, kind: request.kind, output: request.output ?? "out/a.mp4", status: "running", phase: "encode", encodedFrames: 0, totalFrames: 10, percent: 0 };
      renders.push(job);
      renderRequests.push(request);
      return job;
    },
    cancelRender: async (id, jobId) => send({ type: "render-done", id, jobId, status: "cancelled" }),
    events(onEvent, onOpen) {
      send = onEvent;
      onOpen();
      return () => (send = () => {});
    },
  };

  const openPlayer: typeof OpenPlayer = async (_url, _version, events, given = {}) => {
    playerOptions.push(given);
    let last = 0;
    let shown: PreviewView | undefined;
    const draw = (frame: number) => {
      last = frame;
      drawn.push(frame);
      const at = shown;
      queueMicrotask(() => events.onFrame({ close() {} } as ImageBitmap, frame, at));
    };
    const player: Player = {
      config: build().config,
      draw,
      override(list) {
        overrides.push(list);
        draw(last);
      },
      clear() {
        overrides.push("clear");
        draw(last);
      },
      view(next) {
        shown = next;
        views.push(next);
        draw(last);
      },
      inspect: async () => build() as unknown as SceneSnapshot,
      frames: () => drawn.length,
      close() {},
    };
    return player;
  };
  let clock = 0;
  const pending: (() => void)[] = [];
  const studio = createStudio({
    api,
    openPlayer,
    show: () => {},
    audio,
    now: () => clock,
    nextFrame: (f) => void pending.push(f),
    openUrl: (href) => void opened.push(href),
    copyText: async (text) => void copied.push(text),
    ...(options.local === false ? { local: false } : {}),
  });
  return {
    studio,
    patches,
    renders,
    renderRequests,
    createdRequests,
    failCreate: (err: ApiError | null) => void (createError = err),
    overrides,
    playerOptions,
    views,
    opened,
    copied,
    drawn,
    files,
    source: read,
    /** Changes a file as another program would. */
    outside: (path: string, text: string) => wrote(path, text),
    /** Changes a file and says nothing, as when the watcher has not seen it yet. */
    behind: (path: string, text: string) => void files.set(path, text),
    send: (e: StudioEvent) => send(e),
    /** Moves the player's clock on and runs the frames asked for. */
    advance(ms: number) {
      clock += ms;
      for (const f of pending.splice(0)) f();
    },
    /** Waits until every edit is written and shown. */
    async settle() {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 0));
        await studio.idle();
      }
    },
  };
}
