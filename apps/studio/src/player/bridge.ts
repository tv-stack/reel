// The player: reel's own page of a composition, in an iframe on its own local port, driven over
// postMessage (packages/reel/src/studio/protocol.ts). Every frame it draws comes back as an
// ImageBitmap, which the browser hands over without copying the pixels, and the preview shows it as
// a live texture. The iframe itself is never seen; it stays inside the window at almost no opacity,
// since a browser stops the frames of an iframe that is out of view.
import type { PlayerMessage, PreviewView, SceneSnapshot, StudioCommand, StudioConfig, ReelProblem } from "../api/types.ts";

export interface PlayerEvents {
  /** A frame's pixels: `view`, the part of the video they hold and at what scale. The receiver closes the bitmap. */
  onFrame(bitmap: ImageBitmap, frame: number, view: PreviewView | undefined): void;
  onError(error: ReelProblem): void;
}

export interface Player {
  readonly config: StudioConfig;
  /** Draws `frame` and sends its pixels back. Calls while a frame is drawn are merged: only the last one counts. */
  draw(frame: number): void;
  /** Changes props of nodes in memory only (a drag), then draws. */
  override(overrides: { nodeId: number; props: Record<string, unknown> }[]): void;
  /** Takes every override away, then draws. */
  clear(): void;
  /** Draws `view` of the video from now on (a zoomed preview: the part shown, at the size shown), then the frame again. */
  view(view: PreviewView): void;
  inspect(frame: number): Promise<SceneSnapshot>;
  /** Frames drawn and received since it started, for the playback meter. */
  frames(): number;
  close(): void;
}

/** How long a player may take to start (fonts, images, blurs) before it counts as failed. */
const START_TIMEOUT = 60_000;

/** How the player draws: `scale` below 1 draws fewer pixels (the preview's quality); coordinates stay the video's. */
export interface PlayerOptions {
  scale?: number;
  /** Input props in place of the composition's defaults (the Inputs panel): its setup runs with them. */
  props?: Record<string, unknown>;
}

/** Opens the player at `url` and resolves once its composition is set up; rejects with the page's error. */
export function openPlayer(url: string, version: number, events: PlayerEvents, options: PlayerOptions = {}): Promise<Player> {
  const iframe = document.createElement("iframe");
  iframe.title = "player";
  iframe.tabIndex = -1;
  iframe.setAttribute("aria-hidden", "true");
  // Keys and clicks stay with the app.
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:4px;height:4px;border:0;opacity:0.01;pointer-events:none;z-index:-1";
  const address = new URL(url);
  address.searchParams.set("v", String(version));
  if (options.scale && options.scale !== 1) address.searchParams.set("scale", String(options.scale));
  if (options.props && Object.keys(options.props).length) address.searchParams.set("props", JSON.stringify(options.props));
  const { origin } = address;

  const send = (command: StudioCommand) => iframe.contentWindow?.postMessage({ reel: command }, origin);

  let closed = false;
  let drawing = false;
  let wanted: number | null = null;
  let again = false;
  let received = 0;
  let nextId = 0;
  const inspects = new Map<string, { resolve: (s: SceneSnapshot) => void; reject: (e: unknown) => void }>();

  const capture = () => {
    drawing = true;
    again = false;
    send({ type: "capture", format: "bitmap", requestId: "frame" });
  };
  const next = () => {
    if (closed) return;
    if (wanted !== null) {
      const frame = wanted;
      wanted = null;
      send({ type: "draw", frame });
      capture();
    } else if (again) capture();
    else drawing = false;
  };
  const changed = () => {
    if (drawing) again = true;
    else capture();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    removeEventListener("message", onMessage);
    iframe.remove();
    for (const { reject } of inspects.values()) reject(new Error("player closed"));
    inspects.clear();
  };

  let started: ((config: StudioConfig) => void) | null = null;
  let failed: ((error: unknown) => void) | null = null;

  function onMessage(e: MessageEvent) {
    if (e.source !== iframe.contentWindow || e.origin !== origin) return;
    const m = (e.data as { reel?: PlayerMessage } | null)?.reel;
    if (!m) return;
    switch (m.type) {
      case "ready":
        started?.(m.config);
        started = null;
        return;
      case "captured":
        if (m.bitmap) {
          received++;
          events.onFrame(m.bitmap, m.frame, m.view);
        }
        next();
        return;
      case "inspected": {
        const request = m.requestId === undefined ? undefined : inspects.get(m.requestId);
        if (m.requestId !== undefined) inspects.delete(m.requestId);
        request?.resolve(m.snapshot);
        return;
      }
      case "error":
        if (failed && started) {
          failed(m.error);
          return;
        }
        events.onError(m.error);
        for (const { reject } of inspects.values()) reject(m.error);
        inspects.clear();
        // A frame that failed sends no pixels: go on with the next one asked for.
        if (drawing) next();
        return;
      default:
    }
  }
  addEventListener("message", onMessage);

  return new Promise<Player>((resolve, reject) => {
    const timer = setTimeout(() => failed?.({ code: "setup-failed", message: `the player did not start within ${START_TIMEOUT / 1000} s` }), START_TIMEOUT);
    failed = (error) => {
      clearTimeout(timer);
      started = null;
      failed = null;
      close();
      reject(error);
    };
    started = (config) => {
      clearTimeout(timer);
      failed = null;
      resolve({
        config,
        draw(frame) {
          wanted = frame;
          if (!drawing) next();
        },
        override(overrides) {
          send({ type: "override", overrides });
          changed();
        },
        clear() {
          send({ type: "clear-overrides" });
          changed();
        },
        view(view) {
          send({ type: "view", view });
          changed();
        },
        inspect(frame) {
          const requestId = `i${nextId++}`;
          return new Promise<SceneSnapshot>((ok, fail) => {
            inspects.set(requestId, { resolve: ok, reject: fail });
            send({ type: "inspect", requestId, frame });
          });
        },
        frames: () => received,
        close,
      });
    };
    iframe.src = address.href;
    document.body.append(iframe);
  });
}
