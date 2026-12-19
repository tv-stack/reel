// The player inside `reel preview` / `reel studio`'s frame: one composition mounted on a canvas,
// drawing frames, inspecting the live scene tree, applying transient in-memory prop overrides for
// 60 fps dragging without touching disk, and exposing the canvas/frame surface for direct WebGL
// texture upload or postMessage capture.
import type { Node } from "@js-stack/renderer";
import { resize } from "@js-stack/renderer/resize";
import { fitView, sameView, wholeView } from "../shared/view.ts";
import type { Composition } from "../core/composition.ts";
import { mountStage, nodeLabel, type MountedStage, type NodeMeta, type Stage } from "../draw/stage.ts";
import { pageError } from "../browser/runtime.ts";
import type { PropsSchema } from "../core/props.ts";
import { inputProps, readProps } from "../shared/props.ts";
import type {
  AudioTrackSnapshot,
  CapturedFrame,
  NodeOverride,
  NodePropsSnapshot,
  NodeSnapshot,
  PlayerHandle,
  PlayerMessage,
  PreviewView,
  SceneSnapshot,
  StudioCommand,
  StudioConfig,
} from "./protocol.ts";

export type {
  AudioTrackSnapshot,
  CapturedFrame,
  NodeOverride,
  NodePropsSnapshot,
  NodeSnapshot,
  PlayerHandle,
  PlayerMessage,
  SceneSnapshot,
  StudioCommand,
  StudioConfig,
} from "./protocol.ts";

declare global {
  interface Window {
    __reelPlayer?: PlayerHandle;
  }
}

const post = (m: PlayerMessage, transfer: Transferable[] = []) => parent.postMessage({ reel: m }, "*", transfer);

function propsOf(n: Node): NodePropsSnapshot {
  const pad = n.padding;
  const padding: [number, number, number, number] = Array.isArray(pad) ? [pad[0], pad[1], pad[2], pad[3]] : [pad, pad, pad, pad];
  const border = n.border ? { width: n.border.width, color: Number(n.border.color) >>> 0 } : null;
  const shadow = n.shadow
    ? {
        color: typeof n.shadow.color === "number" ? n.shadow.color >>> 0 : String(n.shadow.color),
        ...(n.shadow.blur !== undefined ? { blur: n.shadow.blur } : {}),
        ...(n.shadow.spread !== undefined ? { spread: n.shadow.spread } : {}),
        ...(n.shadow.x !== undefined ? { x: n.shadow.x } : {}),
        ...(n.shadow.y !== undefined ? { y: n.shadow.y } : {}),
      }
    : null;
  return {
    x: n.x,
    y: n.y,
    w: n.w,
    h: n.h,
    scale: n.scale,
    pivotX: n.pivotX,
    pivotY: n.pivotY,
    alpha: n.alpha,
    hidden: n.hidden,
    clip: n.clip,
    color: Number(n.color) >>> 0,
    colorEnd: Number(n.colorEnd) >>> 0,
    gradient: n.gradient,
    radius: n.radius,
    border,
    shadow,
    src: n.src,
    fit: n.fit,
    text: n.text,
    fontSize: n.fontSize,
    fontFamily: n.fontFamily,
    fontWeight: n.fontWeight,
    lineHeight: n.lineHeight,
    maxLines: n.maxLines,
    textAlign: n.textAlign,
    layout: n.layout,
    gap: n.gap,
    padding,
    justify: n.justify,
    align: n.align,
  };
}

function snapshotTree(stage: MountedStage, frame: number, config: StudioConfig, view: PreviewView): SceneSnapshot {
  const { meta } = stage.debug;
  const visit = (n: Node, parentId: number | null, ancestors: string[], parentVisible: boolean): NodeSnapshot => {
    const m: NodeMeta = meta(n) ?? { kind: "node", wrap: false };
    const label = nodeLabel(n, m);
    const parts = [...ancestors, label];
    const r = n.screenRect();
    const visible = parentVisible && !n.hidden && n.wa > 0;
    const snap: NodeSnapshot = {
      id: n.id,
      parentId,
      label,
      path: parts.join(" > "),
      // In the video's pixels, wherever the view moved the stage's root.
      screenRect: { x: r.x + view.x, y: r.y + view.y, w: r.w, h: r.h },
      worldAlpha: n.wa,
      worldScale: n.ws,
      visible,
      props: propsOf(n),
      meta: { ...m },
      ...(n.text != null ? { textFit: stage.fit(n) } : {}),
      children: n.children.map((c) => visit(c, n.id, parts, visible)),
    };
    return snap;
  };
  const audioTracks: AudioTrackSnapshot[] = stage.audioTracks.map((t) => ({
    src: t.src,
    from: t.from ?? 0,
    ...(t.trimStart !== undefined ? { trimStart: t.trimStart } : {}),
    ...(t.duration !== undefined ? { duration: t.duration } : {}),
    ...(t.volume !== undefined ? { volume: t.volume } : {}),
    ...(t.fadeIn !== undefined ? { fadeIn: t.fadeIn } : {}),
    ...(t.fadeOut !== undefined ? { fadeOut: t.fadeOut } : {}),
    ...(t.playbackRate !== undefined ? { playbackRate: t.playbackRate } : {}),
    ...(t.loop !== undefined ? { loop: t.loop } : {}),
    ...(t.loopLength !== undefined ? { loopLength: t.loopLength } : {}),
  }));
  return {
    frame,
    config,
    nodes: stage.renderer.root.children.map((c) => visit(c, null, [], true)),
    audioTracks,
  };
}

function findNode(root: Node, id: number): Node | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return null;
}

/**
 * Mounts a composition on `canvas` (HTMLCanvasElement or OffscreenCanvas) and returns a live
 * player handle supporting frame drawing, scene inspection, transient prop overrides, and surface
 * capture (for dynamic WebGL texture upload or direct host embedding).
 */
export async function mountPlayer(
  composition: Composition<Stage>,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options: { scale?: number; props?: Record<string, unknown> | null } = {},
): Promise<PlayerHandle> {
  // A preview scale below 1 draws fewer pixels; nodes, inspect and overrides stay in video pixels.
  const inputs = inputProps(composition, options.props);
  const stage = await mountStage(composition, canvas, { studio: true, ratio: previewScale(options.scale), props: inputs });
  const { width, height, fps, durationInFrames, background } = stage.config;
  const config: StudioConfig = {
    width,
    height,
    fps,
    durationInFrames,
    ...(background !== undefined ? { background } : {}),
    ...(composition.props || composition.schema
      ? { props: { ...composition.props }, ...(composition.schema ? { schema: JSON.parse(JSON.stringify(composition.schema)) as PropsSchema } : {}), inputs }
      : {}),
  };

  let currentFrame = 0;
  let hasDrawn = false;
  // What the canvas holds: the whole video at the preview's quality until the studio asks for a part.
  let view: PreviewView = wholeView(width, height, previewScale(options.scale));
  // Active transient prop overrides (nodeId -> key/value pairs), applied after each `stage.draw`.
  const overrides = new Map<number, Record<string, unknown>>();
  // Saved pre-override values for static props that `pose(frame)` may not rewrite on its own.
  const originals = new Map<number, Record<string, unknown>>();
  // Serializes draw / override / inspect / capture calls so WebGL state is never read mid-draw.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.then(
      () => {},
      () => {},
    );
    return run;
  };

  function restoreOriginals(): boolean {
    let restored = false;
    for (const [id, saved] of originals) {
      const node = findNode(stage.renderer.root, id);
      if (!node) continue;
      const target = node as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(saved)) {
        target[k] = v;
        restored = true;
      }
    }
    originals.clear();
    return restored;
  }

  async function applyOverrides(forceRedraw = false): Promise<void> {
    let changed = forceRedraw;
    for (const [id, patch] of overrides) {
      const node = findNode(stage.renderer.root, id);
      if (!node) continue;
      const target = node as unknown as Record<string, unknown>;
      const saved: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(patch)) {
        saved[k] = target[k];
        target[k] = v;
        changed = true;
      }
      originals.set(id, saved);
    }
    if (changed) await stage.debug.redraw();
  }

  const clampFrame = (f: number) => Math.max(0, Math.min(durationInFrames - 1, Math.round(f)));

  async function drawNow(frame: number): Promise<{ frame: number; warnings: string[]; ms: number }> {
    const clamped = clampFrame(frame);
    const d0 = performance.now();
    restoreOriginals();
    await stage.draw(clamped, { lenient: true });
    await applyOverrides(false);
    currentFrame = clamped;
    hasDrawn = true;
    return { frame: clamped, warnings: stage.takeWarnings(), ms: Math.round(performance.now() - d0) };
  }

  /**
   * Draws `next` from now on: the canvas takes the part's size at its scale (`resize`: no texture is
   * lost), and the stage's root moves so the part's corner is the canvas's. Nothing happens when it
   * draws that already, so a TV-like steady preview never draws again for it.
   */
  async function setViewNow(next: PreviewView): Promise<{ frame: number; warnings: string[]; ms: number }> {
    const v = fitView(next, width, height);
    if (sameView(v, view)) return { frame: currentFrame, warnings: [], ms: 0 };
    view = v;
    const { renderer } = stage;
    resize(renderer, v.w, v.h, v.scale);
    // `resize` gives the root the canvas's size: it keeps the video's, moved to the part's corner.
    renderer.root.set({ x: -v.x, y: -v.y, w: width, h: height });
    return drawNow(currentFrame);
  }

  /** Re-applies transient overrides on the already-posed frame with a single WebGL redraw (no re-pose). */
  async function redrawOverridesNow(): Promise<{ frame: number; warnings: string[]; ms: number }> {
    if (!hasDrawn) return drawNow(currentFrame);
    const d0 = performance.now();
    const restored = restoreOriginals();
    await applyOverrides(restored);
    return { frame: currentFrame, warnings: stage.takeWarnings(), ms: Math.round(performance.now() - d0) };
  }

  function mergeOverrides(list: NodeOverride[]): void {
    for (const item of list) {
      if (item.props === null) {
        overrides.delete(item.nodeId);
      } else {
        const next = { ...overrides.get(item.nodeId), ...item.props };
        for (const [k, v] of Object.entries(next)) {
          if (v === undefined) delete next[k];
        }
        if (Object.keys(next).length) overrides.set(item.nodeId, next);
        else overrides.delete(item.nodeId);
      }
    }
  }

  async function captureNow(
    format: "bitmap" | "rgba" | "blob" = "bitmap",
    mimeType = "image/png",
    quality = 0.92,
  ): Promise<CapturedFrame> {
    if (!hasDrawn) await drawNow(currentFrame);
    if (format === "bitmap") {
      const bitmap = await createImageBitmap(canvas);
      return { frame: currentFrame, width, height, view, bitmap };
    }
    if (format === "rgba") {
      const gl = stage.debug.gl;
      if (!gl) throw new Error("reel: WebGL context is not available for RGBA capture");
      // The canvas may be smaller than the video (a preview scale): read what it holds.
      const width = canvas.width;
      const height = canvas.height;
      const raw = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      // Flip WebGL bottom-up rows in place to standard top-down RGBA layout using one row scratch buffer.
      const stride = width * 4;
      const tmp = new Uint8Array(stride);
      const half = height >> 1;
      for (let y = 0; y < half; y++) {
        const top = y * stride;
        const bot = (height - 1 - y) * stride;
        tmp.set(raw.subarray(top, top + stride));
        raw.copyWithin(top, bot, bot + stride);
        raw.set(tmp, bot);
      }
      return { frame: currentFrame, width, height, view, rgba: raw.buffer };
    }
    const blob =
      "convertToBlob" in canvas
        ? await canvas.convertToBlob({ type: mimeType, quality })
        : await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), mimeType, quality),
          );
    return { frame: currentFrame, width, height, view, blob };
  }

  return {
    canvas,
    config,
    get frame() {
      return currentFrame;
    },
    get view() {
      return view;
    },
    setView: (next) => enqueue(() => setViewNow(next)),
    draw: (frame) => enqueue(() => drawNow(frame)),
    inspect: (frame) =>
      enqueue(async () => {
        if (frame !== undefined && (!hasDrawn || clampFrame(frame) !== currentFrame)) {
          await drawNow(frame);
        } else if (!hasDrawn) {
          await drawNow(currentFrame);
        }
        return snapshotTree(stage, currentFrame, config, view);
      }),
    override: (nodeId, props) =>
      enqueue(async () => {
        mergeOverrides([{ nodeId, props }]);
        return redrawOverridesNow();
      }),
    setOverrides: (list) =>
      enqueue(async () => {
        mergeOverrides(list);
        return redrawOverridesNow();
      }),
    clearOverrides: (nodeIds) =>
      enqueue(async () => {
        if (nodeIds?.length) {
          for (const id of nodeIds) overrides.delete(id);
        } else {
          overrides.clear();
        }
        return redrawOverridesNow();
      }),
    capture: (format, mimeType, quality) => enqueue(() => captureNow(format, mimeType, quality)),
  };
}

/** A preview scale the player accepts: 1, 0.5 or 0.25 (anything else draws at full size). */
export function previewScale(scale: unknown): number {
  const n = typeof scale === "string" ? Number(scale) : scale;
  return n === 0.5 || n === 0.25 ? n : 1;
}

/** Loads the composition (`load` imports it), mounts it and serves studio commands over postMessage. */
export async function play(load: () => Promise<{ default: Composition<Stage> }>): Promise<void> {
  const t0 = performance.now();
  // Transparent on the studio's dark page (a light color scheme would paint the frame white).
  document.documentElement.style.cssText = "color-scheme:dark;background:transparent";
  document.body.style.cssText = "margin:0;background:transparent;overflow:hidden;display:grid;place-items:center;height:100vh";
  const canvas = document.createElement("canvas");
  // The canvas keeps the video's pixels; CSS fits it in the frame.
  canvas.style.cssText = "max-width:100vw;max-height:100vh;width:auto;height:auto;display:block";
  document.body.append(canvas);
  let player: PlayerHandle;
  try {
    const composition = (await load()).default;
    // `?scale=0.5` (the studio's preview quality) draws the frames at half the video's size, and
    // `?props={...}` (the studio's Inputs panel) sets the composition up with those input props.
    const query = new URLSearchParams(location.search);
    player = await mountPlayer(composition, canvas, { scale: previewScale(query.get("scale")), props: readProps(query.get("props")) });
    window.__reelPlayer = player;
  } catch (e) {
    const error = pageError(e, "setup-failed");
    if (error.message.startsWith("composition: ")) error.code = "composition-invalid";
    window.__reelError = error;
    post({ type: "error", error });
    return;
  }
  post({ type: "ready", config: player.config, ms: Math.round(performance.now() - t0) });

  // Coalesces rapid `draw` / `override` requests while a frame is in flight so 60 fps dragging
  // never builds up a backlog.
  let wantedFrame: number | null = null;
  let pendingOverrides: NodeOverride[] | null = null;
  let clearAll = false;
  let clearIds: number[] | null = null;
  let busy = false;

  const pump = async () => {
    if (busy) return;
    busy = true;
    while (wantedFrame !== null || pendingOverrides !== null || clearAll || clearIds !== null) {
      const f = wantedFrame;
      const ovs = pendingOverrides;
      const doClearAll = clearAll;
      const doClearIds = clearIds;
      wantedFrame = null;
      pendingOverrides = null;
      clearAll = false;
      clearIds = null;
      try {
        let drawn: { frame: number; warnings: string[]; ms: number } | null = null;
        if (doClearAll) drawn = await player.clearOverrides();
        else if (doClearIds) drawn = await player.clearOverrides(doClearIds);
        if (ovs) drawn = await player.setOverrides(ovs);
        if (f !== null) drawn = await player.draw(f);
        if (drawn) post({ type: "drawn", frame: drawn.frame, warnings: drawn.warnings, ms: drawn.ms });
      } catch (e) {
        post({ type: "error", error: pageError(e, "pose-failed") });
      }
    }
    busy = false;
  };

  addEventListener("message", (e: MessageEvent) => {
    const m = (e.data as { reel?: StudioCommand } | null)?.reel;
    if (!m || typeof m.type !== "string") return;
    if (m.type === "draw") {
      wantedFrame = m.frame;
      void pump();
      return;
    }
    if (m.type === "override") {
      const batch: NodeOverride[] = [];
      if (m.overrides?.length) batch.push(...m.overrides);
      if (m.nodeId !== undefined && m.props !== undefined) batch.push({ nodeId: m.nodeId, props: m.props });
      if (!batch.length) return;
      pendingOverrides = pendingOverrides ? [...pendingOverrides, ...batch] : batch;
      void pump();
      return;
    }
    if (m.type === "clear-overrides") {
      if (m.nodeIds?.length) {
        const drop = new Set(m.nodeIds);
        if (pendingOverrides) {
          pendingOverrides = pendingOverrides.filter((o) => !drop.has(o.nodeId));
          if (!pendingOverrides.length) pendingOverrides = null;
        }
        if (!clearAll) clearIds = clearIds ? [...clearIds, ...m.nodeIds] : [...m.nodeIds];
      } else {
        // Clear-all supersedes any earlier queued overrides so a drag-release never gets re-applied.
        pendingOverrides = null;
        clearIds = null;
        clearAll = true;
      }
      void pump();
      return;
    }
    if (m.type === "view") {
      const v0 = performance.now();
      void player
        .setView(m.view)
        .then((drawn) => post({ type: "drawn", frame: drawn.frame, warnings: drawn.warnings, ms: Math.round(performance.now() - v0) }))
        .catch((err: unknown) => post({ type: "error", error: pageError(err, "pose-failed") }));
      return;
    }
    if (m.type === "inspect") {
      const i0 = performance.now();
      void player
        .inspect(m.frame)
        .then((snapshot) => post({ type: "inspected", requestId: m.requestId, snapshot, ms: Math.round(performance.now() - i0) }))
        .catch((err: unknown) => post({ type: "error", error: pageError(err, "pose-failed") }));
      return;
    }
    if (m.type === "capture") {
      void player
        .capture(m.format ?? "bitmap", m.mimeType, m.quality)
        .then((cap) => {
          const transfer: Transferable[] = [];
          if (cap.bitmap) transfer.push(cap.bitmap);
          if (cap.rgba) transfer.push(cap.rgba);
          post(
            {
              type: "captured",
              requestId: m.requestId,
              frame: cap.frame,
              width: cap.width,
              height: cap.height,
              view: cap.view,
              ...(cap.bitmap ? { bitmap: cap.bitmap } : {}),
              ...(cap.rgba ? { rgba: cap.rgba } : {}),
              ...(cap.blob ? { blob: cap.blob } : {}),
            },
            transfer,
          );
        })
        .catch((err: unknown) => post({ type: "error", error: pageError(err, "render-failed") }));
    }
  });
}
