// Exports of browser projects, in the page: the project's export page (render.html, the CLI's page
// runtime, packages/reel/src/browser/runtime.ts) is opened in a hidden frame and driven as the CLI
// drives it over the DevTools protocol, so every frame is drawn and encoded by the same code: H.264
// or VP9 (with alpha) through WebCodecs, the audio mixed and encoded there too, and the chunks
// muxed here (mux.ts, in memory) into an MP4 or a WebM. GIFs (gif.ts) and PNG frames (a zip) take
// the frames' pixels the same way. The file is then downloaded, and also written into the project
// when it is a folder on the computer.
import type { FramesOptions, PageAudioReport, PageResult, PageVideoReport, ReelPage, WireChunk } from "../../../../../packages/reel/src/browser/runtime.ts";
import { gifColors, gifFrames, imageQuality, qualityBitrate, scaledSize, sequenceName } from "../../../../../packages/reel/src/node/formats.ts";
import { GifWriter } from "../../../../../packages/reel/src/node/gif.ts";
import { createMuxer, type Muxer } from "../../../../../packages/reel/src/node/mux.ts";
import { avcCodec, vp9Codec } from "../../../../../packages/reel/src/shared/codec.ts";
import { sheetFrames } from "../../../../../packages/reel/src/shared/frames.ts";
import { splitFrames } from "../../../../../packages/reel/src/shared/segments.ts";
import { ApiError } from "../client.ts";
import type { ExportKind, RenderJob, RenderRequest } from "../types.ts";
import type { Build } from "./compiler.ts";
import { writeZip } from "../../lib/zip.ts";

/** What an export needs of its project. */
export interface ExportOptions {
  id: string;
  name: string;
  /** The project's folder address: its export page is `render.html` there. */
  url: string;
  /** Bundles the export page's code (it fails with the build's error). */
  build(): Promise<Build>;
  /** Writes the file into the project too (a folder on the computer). */
  save?: (path: string, data: Blob) => Promise<void>;
}

export interface ExportRunner {
  start(project: ExportOptions, request: RenderRequest, onChange: (job: RenderJob) => void): Promise<RenderJob>;
  cancel(jobId: string): void;
}

/** Whether this browser can encode video (WebCodecs). */
export const canEncodeVideo = (): boolean => typeof globalThis.VideoEncoder === "function" && typeof globalThis.EncodedVideoChunk === "function";

type PageWindow = Window & { __reel?: ReelPage; __reelError?: { code: string; message: string }; __reelEmit?: (chunks: WireChunk[]) => Promise<void> };

const cancelled = () => Object.assign(new Error("render cancelled"), { name: "AbortError" });

/** The file name an export downloads as: the last part of the output the dialog shows. */
export function fileName(output: string, kind: ExportKind): string {
  const last = output.replace(/\/+$/, "").split("/").at(-1) || "video";
  return kind === "sequence" ? `${last.replace(/\.zip$/i, "")}.zip` : last;
}

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

export interface ExporterOptions {
  /** Hands the finished file to the user (an `<a download>`, or a test's). */
  download(name: string, blob: Blob): void;
  /** Opens the export page (a hidden frame); `close` removes it. */
  openPage?: (url: string) => Promise<{ window: PageWindow; close(): void }>;
  newId?: () => string;
}

/** A hidden frame at `url`, once its page has set up (or failed to). */
async function hiddenPage(url: string): Promise<{ window: PageWindow; close(): void }> {
  const frame = document.createElement("iframe");
  frame.title = "export";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  // In the window, barely visible: a browser stops drawing a frame it does not show.
  frame.style.cssText = "position:fixed;left:0;bottom:0;width:4px;height:4px;border:0;opacity:0.01;pointer-events:none;z-index:-1";
  frame.src = url;
  document.body.append(frame);
  const close = () => frame.remove();
  for (let i = 0; i < 1200; i++) {
    const w = frame.contentWindow as PageWindow | null;
    if (w?.__reel) return { window: w, close };
    if (w?.__reelError) {
      close();
      throw new ApiError(w.__reelError.code, w.__reelError.message, 400);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  close();
  throw new ApiError("browser-failed", "the export page did not start within a minute", 500);
}

const value = <T>(r: PageResult<T>): T => {
  if (!r.ok) throw new ApiError(r.error.code, r.error.message, 400);
  return r.value;
};

export function createExporter(o: ExporterOptions): ExportRunner {
  const running = new Map<string, { abort(): void }>();
  const newId = o.newId ?? (() => crypto.randomUUID());
  const openPage = o.openPage ?? hiddenPage;

  async function run(project: ExportOptions, request: RenderRequest, job: RenderJob, update: (patch: Partial<RenderJob>) => void, signal: { aborted: boolean }): Promise<Blob> {
    const kind = request.kind;
    if ((kind === "video" || kind === "webm") && !canEncodeVideo()) throw new ApiError("encoder-unsupported", "this browser cannot encode video (no WebCodecs)", 400);
    await project.build();
    if (signal.aborted) throw cancelled();
    const page = await openPage(new URL(`render.html?v=${Date.now()}`, project.url).href);
    running.set(job.jobId, {
      abort() {
        signal.aborted = true;
        page.close();
      },
    });
    try {
      const w = page.window;
      const reel = w.__reel!;
      const config = reel.config;
      const from = Math.max(0, request.from ?? 0);
      const to = Math.min(request.to ?? config.durationInFrames, config.durationInFrames);
      if (kind === "still" || kind === "sheet") {
        // One image: its upload is caught here (see `catchUploads`).
        const uploads = catchUploads(w);
        const ext = kind === "still" ? (job.output.split(".").at(-1) ?? "png").toLowerCase() : "jpg";
        const type = IMAGE_TYPES[ext] ?? "image/png";
        if (kind === "still") {
          const frame = Math.max(0, Math.min(Math.round(request.frame ?? 0), config.durationInFrames - 1));
          value(await reel.still(frame, type, imageQuality(request.quality, 0.92), "reel-upload:still"));
        } else {
          const frames = sheetFrames(0, config.durationInFrames, { count: request.count ?? 12 });
          const columns = frames.length <= 4 ? frames.length : frames.length <= 9 ? 3 : 4;
          value(await reel.sheet({ frames, columns, tileWidth: 480, guides: 0, lenient: false }, type, 0.9, "reel-upload:sheet"));
        }
        return uploads.take(0);
      }
      if (!(to > from)) throw new ApiError("usage", `no frames to render (${from} to ${to}; the video has ${config.durationInFrames})`, 400);
      if (kind === "gif" || kind === "sequence") {
        const gif = kind === "gif";
        const scale = request.scale ?? (gif ? Math.min(1, 640 / config.width) : 1);
        const size = scaledSize(config.width, config.height, scale);
        const picked = gif ? gifFrames(from, to, config.fps, request.fps ?? Math.min(15, config.fps)) : { frames: Array.from({ length: to - from }, (_, i) => from + i), delays: [] as number[] };
        update({ phase: "drawing", totalFrames: picked.frames.length });
        const parts: Uint8Array[] = [];
        const writer = gif ? new GifWriter({ write: (b) => void parts.push(b.slice()), close() {} }, { width: size.width, height: size.height, colors: gifColors(request.quality ?? "high") }) : null;
        const pngs: { path: string; data: Blob }[] = [];
        const last = picked.frames.at(-1)!;
        let done = 0;
        catchUploads(w, async (i, body) => {
          if (signal.aborted) throw cancelled();
          if (writer) writer.addFrame(new Uint8Array(await body.arrayBuffer()), picked.delays[i]!);
          else pngs.push({ path: sequenceName(picked.frames[i]!, last), data: body });
          done++;
          update({ encodedFrames: done, percent: Math.round((done / picked.frames.length) * 100) });
        });
        const frames: FramesOptions = { frames: picked.frames, width: size.width, height: size.height, type: gif ? "rgba" : "image/png", upload: "reel-upload:frame" };
        value(await reel.frames(frames));
        if (signal.aborted) throw cancelled();
        update({ phase: "writing" });
        if (writer) {
          writer.finish();
          return new Blob(parts as BlobPart[], { type: "image/gif" });
        }
        return writeZip(pngs);
      }
      // MP4 or WebM: one run of frames, one encoder (software when the browser has it: the CLI's
      // default encoder, so the bytes match a single-encoder render), the audio first.
      const webm = kind === "webm";
      const total = to - from;
      update({ phase: "encoding", totalFrames: total });
      const audioChunks: WireChunk[] = [];
      let sink: (chunks: WireChunk[]) => Promise<void> = async (chunks) => void audioChunks.push(...chunks);
      w.__reelEmit = (chunks) => sink(chunks);
      const audio = config.audio ? value(await reel.audio(from, to, 192e3, webm)) : null;
      if (signal.aborted) throw cancelled();
      let muxer = null as Promise<Muxer> | null;
      let queue = Promise.resolve();
      let encoded = 0;
      const startMuxer = (first: WireChunk, report: PageAudioReport | null) =>
        createMuxer(
          null,
          {
            codec: webm ? vp9Codec(config.width, config.height, config.fps) : avcCodec(config.width, config.height, config.fps),
            width: config.width,
            height: config.height,
            fps: config.fps,
            description: first.description,
            container: webm ? "webm" : "mp4",
            alpha: webm && !!first.alpha,
          },
          report,
          () => import("mediabunny"),
        ).then(async (m) => {
          if (report) await m.addAudio(audioChunks);
          return m;
        });
      sink = (chunks) => {
        queue = queue.then(async () => {
          if (signal.aborted || !chunks.length) return;
          muxer ??= startMuxer(chunks[0]!, audio);
          await (await muxer).addVideo(chunks);
          encoded = Math.min(total, encoded + chunks.length);
          update({ encodedFrames: encoded, percent: Math.round((encoded / total) * 100) });
        });
        return queue;
      };
      const keyFrameInterval = Math.round(config.fps * 2);
      const options = {
        bitrate: qualityBitrate(request.quality ?? "high", config.width, config.height, config.fps),
        keyFrameInterval,
        origin: from,
        segments: splitFrames(from, to, 1, keyFrameInterval),
        ...(webm ? { codec: "vp9" as const, ...(request.alpha === false ? { alpha: false } : {}) } : {}),
        ...(request.content ? { content: request.content } : {}),
      };
      let report: PageVideoReport;
      try {
        report = value(await reel.render({ ...options, acceleration: "software" }));
      } catch (e) {
        // A browser without a software encoder for this codec: let it pick one.
        if (!(e instanceof ApiError && e.code === "encoder-unsupported") || muxer) throw e;
        report = value(await reel.render({ ...options, acceleration: "auto" }));
      }
      await queue;
      if (signal.aborted) throw cancelled();
      if (!muxer) throw new ApiError("render-failed", "no frame was encoded", 500);
      update({ phase: "muxing" });
      const bytes = await (await muxer).finish();
      void report;
      return new Blob([bytes!], { type: webm ? "video/webm" : "video/mp4" });
    } finally {
      page.close();
      running.delete(job.jobId);
    }
  }

  return {
    async start(project, request, onChange) {
      const kind = request.kind;
      const output = request.output?.trim() || `out/${project.name}`;
      const job: RenderJob = { jobId: newId(), id: project.id, kind, output, status: "running", phase: "preparing", encodedFrames: 0, totalFrames: 0, percent: 0 };
      const signal = { aborted: false };
      running.set(job.jobId, { abort: () => void (signal.aborted = true) });
      const update = (patch: Partial<RenderJob>) => {
        Object.assign(job, patch);
        onChange({ ...job });
      };
      void run(project, request, job, update, signal).then(
        async (blob) => {
          const name = fileName(output, kind);
          o.download(name, blob);
          if (project.save) await project.save(kind === "sequence" ? `${output.replace(/\/+$/, "")}.zip` : output, blob).catch(() => {});
          update({ status: "done", phase: "done", percent: 100, encodedFrames: job.totalFrames });
        },
        (e: unknown) => {
          if (signal.aborted) return update({ status: "cancelled", phase: "cancelled" });
          const a = e instanceof ApiError ? e : new ApiError("render-failed", e instanceof Error ? e.message : String(e), 500);
          update({ status: "error", phase: "error", error: { code: a.code, message: a.message } });
        },
      );
      return { ...job };
    },
    cancel(jobId) {
      running.get(jobId)?.abort();
    },
  };
}

/**
 * Catches the page's uploads (its `fetch` POSTs to `reel-upload:...` addresses, which the CLI
 * serves over HTTP): `each` gets every body in order, or `take(n)` waits for the n-th one.
 */
function catchUploads(w: PageWindow, each?: (i: number, body: Blob) => Promise<void>) {
  const bodies: Blob[] = [];
  const waiting = new Map<number, (b: Blob) => void>();
  let order = Promise.resolve();
  let count = 0;
  const own = w.fetch.bind(w);
  w.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!address.startsWith("reel-upload:")) return own(input, init);
    const i = count++;
    const body = init?.body instanceof Blob ? init.body : new Blob([init?.body as BlobPart]);
    bodies[i] = body;
    waiting.get(i)?.(body);
    order = order.then(() => each?.(i, body));
    return order.then(() => new Response(null, { status: 204 }));
  }) as typeof fetch;
  return {
    take: (i: number) => (bodies[i] ? Promise.resolve(bodies[i]!) : new Promise<Blob>((resolve) => waiting.set(i, resolve))),
  };
}
