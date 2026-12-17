// The page side of the CLI: mounts the composition on a WebGL canvas, draws stills and encodes
// frames with WebCodecs. Encoded chunks leave the page through `__reelEmit` (a Playwright
// binding); no frame is ever screenshotted.
import type { Composition, VideoContent } from "../core/composition.ts";
import { mountStage, type Stage } from "../draw/stage.ts";
import { encodeAudio, mixAudio } from "./audio.ts";
import { checkStage, type CheckOptions, type PageProblem } from "./check.ts";
import { encodeVideo, type VideoEncodeOptions } from "./encode.ts";
import { drawSheet, type SheetOptions } from "./sheet.ts";

/** One encoded chunk, as it crosses to Node (data in base64). */
export interface WireChunk {
  /** The segment it belongs to, or -1 for audio. */
  segment: number;
  data: string;
  key: boolean;
  timestamp: number;
  duration: number;
  /** The avcC record (base64), on the first chunk of a segment. */
  description?: string;
  /** The encoded alpha picture (base64), with VP9 and transparency. */
  alpha?: string;
}

/** What a video render of a page reports. */
export interface PageVideoReport {
  frames: number;
  codec: string;
  /** The avcC record, base64. */
  description: string | null;
  drawMs: number;
  encodeMs: number;
  /** What the encoder was tuned for. */
  content: VideoContent;
  /** Each frame carries an alpha picture (VP9 of a transparent composition). */
  alpha: boolean;
  warnings: string[];
}

/** What an audio render reports (its packets went out with segment -1). */
export interface PageAudioReport {
  codec: "aac" | "opus";
  codecString: string;
  sampleRate: number;
  numberOfChannels: number;
  description: string | null;
}

/** A failure in the page, with the code the CLI prints and the stack it maps to a source line. */
export interface PageError {
  code: string;
  message: string;
  stack?: string;
  /** Where the failed asset was asked for. */
  at?: string;
  frame?: number;
}

/** What every call into the page resolves: its value, or the error it threw. */
export type PageResult<T> = { ok: true; value: T } | { ok: false; error: PageError };

declare global {
  interface Window {
    __reel?: ReelPage;
    __reelError?: PageError;
    __reelEmit?: (chunks: WireChunk[]) => Promise<void>;
  }
}

/** What the CLI calls in the page. */
/** Frames drawn one by one and POSTed to `${upload}-${i}`: PNG files, or raw RGBA pixels (not premultiplied) for a GIF. */
export interface FramesOptions {
  frames: number[];
  /** The size of each image; the picture is scaled to it. */
  width: number;
  height: number;
  type: "image/png" | "rgba";
  upload: string;
}

export interface ReelPage {
  config: { width: number; height: number; fps: number; durationInFrames: number; audio: number; transparent: boolean };
  /** Milliseconds from navigation to the module's start, of setup, and of loading the images. */
  timings: { boot: number; setup: number; load: number };
  /** Draws `frame`, POSTs it as an image file of `type` to `upload` (a URL), and returns the warnings. */
  still(frame: number, type: string, quality: number, upload: string): Promise<PageResult<{ warnings: string[] }>>;
  /** Draws a grid of frames and POSTs it like a still. */
  sheet(o: SheetOptions, type: string, quality: number, upload: string): Promise<PageResult<{ warnings: string[] }>>;
  /** Draws `o.frames` in order and POSTs each as an image or as pixels (PNG sequences and GIFs). */
  frames(o: FramesOptions): Promise<PageResult<{ warnings: string[] }>>;
  /** The rendered checks of `reel check`. */
  check(o: CheckOptions): Promise<PageResult<{ problems: PageProblem[]; samples: number }>>;
  render(options: VideoEncodeOptions): Promise<PageResult<PageVideoReport>>;
  /** Mixes and encodes the soundtrack of frames `from` to `to` (Opus with `opus`); null when there is none. */
  audio(from: number, to: number, bitrate: number, opus?: boolean): Promise<PageResult<PageAudioReport | null>>;
}

/** A thrown value as a `PageError`; errors without a code get `fallback`. */
export function pageError(e: unknown, fallback: string): PageError {
  const o = (e && typeof e === "object" ? e : {}) as Partial<PageError> & { message?: string; stack?: string };
  return {
    code: typeof o.code === "string" ? o.code : fallback,
    message: e instanceof Error ? e.message : String(e),
    ...(o.stack ? { stack: o.stack } : {}),
    ...(o.at ? { at: o.at } : {}),
    ...(o.frame !== undefined ? { frame: o.frame } : {}),
  };
}

/** Runs `fn` and resolves its value or its error: an exception cannot cross CDP with its code. */
async function guard<T>(fn: () => Promise<T>): Promise<PageResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: pageError(e, "render-failed") };
  }
}

async function upload(canvas: HTMLCanvasElement, type: string, quality: number, url: string): Promise<void> {
  const body = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), type, quality),
  );
  // Binary over HTTP to the CLI's server: no base64, no DevTools message.
  const res = await fetch(url, { method: "POST", body });
  if (!res.ok) throw new Error(`reel: the upload failed (${res.status})`);
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}

export async function boot(composition: Composition<Stage>): Promise<void> {
  const booted = performance.now();
  const canvas = document.createElement("canvas");
  document.body.style.margin = "0";
  document.body.append(canvas);
  const stage = await mountStage(composition, canvas);
  const { width, height, fps, durationInFrames } = composition;
  const emit = (chunks: WireChunk[]) => window.__reelEmit!(chunks);

  window.__reel = {
    config: { width, height, fps, durationInFrames, audio: stage.audioTracks.length, transparent: stage.transparent },
    timings: { boot: Math.round(booted), ...stage.timings },

    still: (frame, type, quality, url) =>
      guard(async () => {
        await stage.draw(frame);
        await upload(canvas, type, quality, url);
        return { warnings: stage.takeWarnings() };
      }),

    sheet: (o, type, quality, url) =>
      guard(async () => {
        const sheet = await drawSheet(stage, canvas, o);
        await upload(sheet, type, quality, url);
        return { warnings: stage.takeWarnings() };
      }),

    frames: (o) =>
      guard(async () => {
        const same = o.width === width && o.height === height;
        // A scaled image is drawn into a 2D canvas first; so are pixels, which it reads back straight.
        const scratch = same && o.type === "image/png" ? null : document.createElement("canvas");
        const ctx = scratch?.getContext("2d", { willReadFrequently: o.type === "rgba" }) ?? null;
        if (scratch && ctx) {
          scratch.width = o.width;
          scratch.height = o.height;
          ctx.imageSmoothingQuality = "high";
        }
        for (let i = 0; i < o.frames.length; i++) {
          await stage.draw(o.frames[i]!);
          const url = `${o.upload}-${i}`;
          if (!scratch || !ctx) {
            await upload(canvas, "image/png", 1, url);
            continue;
          }
          ctx.clearRect(0, 0, o.width, o.height);
          ctx.drawImage(canvas, 0, 0, o.width, o.height);
          if (o.type === "image/png") {
            await upload(scratch, "image/png", 1, url);
            continue;
          }
          const pixels = ctx.getImageData(0, 0, o.width, o.height).data;
          const res = await fetch(url, { method: "POST", body: pixels });
          if (!res.ok) throw new Error(`reel: the upload failed (${res.status})`);
        }
        return { warnings: stage.takeWarnings() };
      }),

    check: (o) => guard(() => checkStage(stage, composition as Composition<unknown>, canvas, o)),

    render: (o) => guard(async () => {
      // The CLI's --content, else the composition's.
      const content = o.content ?? composition.content ?? "default";
      // Transparency is kept only where there is some: a VP9 render of a transparent picture.
      const alpha = o.codec === "vp9" && o.alpha !== false && stage.transparent;
      const r = await encodeVideo(stage, canvas, { ...o, content, alpha }, (frames) =>
        emit(
          frames.map((f) => ({
            ...f,
            data: toBase64(f.data),
            description: f.description && toBase64(f.description),
            alpha: f.alpha && toBase64(f.alpha),
          })),
        ),
      );
      return {
        frames: r.frames,
        codec: r.codec,
        description: r.description && toBase64(r.description),
        drawMs: r.drawMs,
        encodeMs: r.encodeMs,
        content,
        alpha,
        warnings: stage.takeWarnings(),
      };
    }),

    audio: (from, to, bitrate, opus) => guard(async () => {
      const mixed = await mixAudio(stage.audioTracks, fps, from, to);
      if (!mixed) return null;
      const r = await encodeAudio(
        mixed,
        bitrate,
        (packets) => emit(packets.map((p) => ({ ...p, segment: -1, data: toBase64(p.data) }))),
        opus === true,
      );
      return { ...r, description: r.description && toBase64(r.description) };
    }),
  };
}
