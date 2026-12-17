// Renders with an open composition: a video (pages encode runs of frames in parallel; chunks
// stream back and are muxed here in order) or a still (one frame to an image file).
import { randomUUID } from "node:crypto";
import { availableParallelism, totalmem } from "node:os";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import type { Acceleration, VideoEncodeOptions } from "../browser/encode.ts";
import type { VideoContent } from "../core/composition.ts";
import type { FramesOptions, PageAudioReport, PageVideoReport, WireChunk } from "../browser/runtime.ts";
import { avcCodec, vp9Codec } from "../shared/codec.ts";
import { gifColors, gifFrames, imageQuality, qualityBitrate, scaledSize, sequenceName, type Quality, type RenderFormat } from "./formats.ts";
import { GifWriter } from "./gif.ts";
import { fixedRuns, splitFrames, type Segment } from "../shared/segments.ts";
import { createMuxer, loadMuxer, type Muxer } from "./mux.ts";
import { stopwatch, type Project, type ReelTab, type Timings } from "./session.ts";
import { ReelError } from "./errors.js";
import { sheetFrames } from "../shared/frames.ts";

export interface VideoOptions {
  /** A file (.mp4, .webm, .gif), or the folder of a PNG sequence. */
  output: string;
  /** What is written: MP4 (the default), WebM (VP9, Opus), an animated GIF, or numbered PNG files. */
  format?: RenderFormat;
  acceleration: Acceleration;
  /** Video bits per second; default from `quality`, else 8M. */
  bitrate?: number;
  /** A preset: bits per second for MP4 and WebM, colors for a GIF (default high). */
  quality?: Quality;
  /** WebM: keep the picture's transparency (default: when the background has any). */
  alpha?: boolean;
  /** GIF and PNG: the picture's scale, 0.05 to 1 (GIF default: at most 640 px wide). */
  scale?: number;
  /** GIF: frames per second, at most the video's (default 15). */
  fps?: number;
  /** Audio bits per second. Default 192k. */
  audioBitrate?: number;
  /**
   * Runs of frames encoded at the same time, then joined into one file without encoding again.
   * A number, or "auto" (the default): see {@link autoConcurrency}. By default the runs share
   * one page (one encoder each, taking turns on its canvas): the fastest, but encoders that
   * share a process do not give the same bytes twice. With `deterministic`, each run gets a
   * page (a browser renderer process) of its own.
   */
  concurrency?: number | "auto";
  /**
   * The same bytes every time, for any `concurrency`: one encoder per page, and a new encoder
   * at every key frame (every 2 s), so each 2 s of video is encoded from a clean state. Slower
   * for short videos (each page costs its own start). Software only: hardware encoders do not
   * promise the same bytes twice.
   */
  deterministic?: boolean;
  /** Pages, overriding `concurrency` (with `segments`). */
  pages?: number;
  /** Encoders per page, with `pages`. */
  segments?: number;
  from?: number;
  to?: number;
  /** See `VideoEncodeOptions.queue`. */
  queue?: number;
  /** What the encoder is tuned for; default the composition's `content` (see `CompositionConfig.content`). */
  content?: VideoContent;
  /** Optional progress callback (called as video chunks arrive and before muxing). */
  onProgress?: (p: VideoProgress) => void;
  /** Optional abort signal to cancel an in-flight render. */
  signal?: AbortSignal;
}

export interface VideoProgress {
  phase: "preparing" | "encoding" | "muxing" | "writing";
  encodedFrames: number;
  totalFrames: number;
}

export interface VideoReport {
  /** What was written. */
  format: RenderFormat;
  frames: number;
  codec: string;
  /** WebM: frames carry an alpha picture. */
  alpha?: boolean;
  audio: string | null;
  width: number;
  height: number;
  /** The runs encoded at the same time (deterministic: the pages at once). */
  concurrency: number;
  /** The pages that encoded (deterministic: one per run, each fresh). */
  pages: number;
  /** The most runs one page encoded at once. */
  segments: number;
  deterministic: boolean;
  /** What the encoder was tuned for. */
  content: VideoContent;
  /** Per page: ms drawing, ms encoding. */
  drawMs: number[];
  encodeMs: number[];
}

export interface RenderResult {
  output: string;
  report: VideoReport;
  warnings: string[];
  timings: Timings;
}

/** From this length on, encoders that share a page are capped at `LONG_VIDEO_ENCODERS`. */
export const LONG_VIDEO_SECONDS = 20;
export const LONG_VIDEO_ENCODERS = 4;

/**
 * How many runs to encode at once when none is asked for. Hardware: 1 (the GPU's media engine is
 * shared: more encoders only queue on it, at the same frames per second). Software, each run in
 * a page of its own (`ownPages`): half the logical cores (the encoders, not the drawing, are the
 * limit; on 8 cores 4 is as fast as more), at most 8 and one per 1.5 GB of memory (a page holds
 * the composition's images), and no more than one per 5 s of video (starting a page costs more
 * than it saves on a short video). Software, runs sharing one page: three quarters of the
 * logical cores, at most 8 (another encoder in the page costs next to nothing; on 8 cores a
 * 10 s video is 5% faster with 5 than with 4), and at most 4 from 20 s of video on (on 8 cores
 * 4 encoders are as fast as 6 there, or faster: 60 s 4.25 s against 4.40 s, and each encoder
 * holds some 20 to 30 MB). Never more than one run per 2 seconds of video (a run starts on a
 * key frame).
 */
export function autoConcurrency(acceleration: Acceleration, frames: number, fps: number, ownPages = true): number {
  const cores = availableParallelism();
  const machine =
    acceleration === "hardware"
      ? 1
      : ownPages
        ? Math.min(Math.max(1, Math.floor(cores / 2)), Math.max(1, Math.floor(totalmem() / 1.5e9)), 8)
        : Math.min(Math.max(1, Math.round((cores * 3) / 4)), 8);
  const seconds = frames / fps;
  const long = !ownPages && seconds >= LONG_VIDEO_SECONDS ? LONG_VIDEO_ENCODERS : Infinity;
  return Math.max(1, Math.min(machine, long, ownPages ? Math.ceil(seconds / 5) : Infinity, Math.ceil(seconds / 2)));
}

export async function renderVideo(project: Project, o: VideoOptions, timings: Timings = {}): Promise<RenderResult> {
  if (o.format === "gif" || o.format === "png") return renderFrames(project, o, timings);
  const webm = o.format === "webm";
  const lap = stopwatch(timings);
  const checkAborted = () => {
    if (o.signal?.aborted) {
      const err = new Error("render cancelled");
      err.name = "AbortError";
      throw err;
    }
  };
  checkAborted();
  if (webm && o.acceleration === "hardware") {
    throw new ReelError("usage", "WebM is encoded in software (VP9): drop --hw", { hint: "Render WebM without --hw, or an MP4 with it." });
  }
  if (o.deterministic && o.acceleration === "hardware") {
    throw new ReelError("usage", "--deterministic is software only: hardware encoders do not give the same bytes twice", {
      hint: "Drop --hw (software is the default) or drop --deterministic.",
    });
  }
  if (o.deterministic && (o.pages !== undefined || o.segments !== undefined)) {
    throw new ReelError("usage", "--deterministic picks its own pages: drop --pages and --segments");
  }
  // --segments alone means one page with that many encoders.
  if (o.segments !== undefined && o.pages === undefined) o = { ...o, pages: 1 };
  void loadMuxer();
  const fixed = o.deterministic === true;
  const auto = o.concurrency === undefined || o.concurrency === "auto";
  // The first page's config cuts the frames. Pages asked for by --pages start loading with it.
  // A deterministic render starts a second, fresh page with it too when it will run two at once.
  const configTab = project.startTabs(o.pages ?? 1)[0]!;
  const early: Promise<ReelTab>[] = [];
  if (fixed && (auto ? autoConcurrency(o.acceleration, Infinity, 1) > 1 : (o.concurrency as number) > 1)) early.push(project.openTab());
  const config = await configTab.then((t) => t.config);
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(o.to ?? config.durationInFrames, config.durationInFrames);
  const totalFrames = to - from;
  if (!(to > from)) {
    for (const t of early) void t.then((x) => project.closeTab(x), () => {});
    throw new ReelError("usage", `no frames to render (${from} to ${to}; the video has ${config.durationInFrames})`);
  }
  checkAborted();
  o.onProgress?.({ phase: "preparing", encodedFrames: 0, totalFrames });
  const keyFrameInterval = Math.round(config.fps * 2);
  const bitrate = o.bitrate ?? (o.quality ? qualityBitrate(o.quality, config.width, config.height, config.fps) : 8e6);

  // The runs, and the pages that encode them:
  // - default: one page, one encoder per run, the encoders taking turns on its canvas (the
  //   fastest: no second page to start; not the same bytes twice);
  // - --pages: that many pages from the pool, each with --segments encoders;
  // - deterministic: fixed runs, each in a page of its own that has never encoded (an encoder
  //   gives the same bytes only as the first in its renderer process); `concurrency` pages at once.
  let segments: Segment[];
  let jobs: Segment[][];
  let slots: number;
  if (fixed) {
    segments = fixedRuns(from, to, config.fps);
    jobs = segments.map((s) => [s]);
    slots = Math.min(segments.length, auto ? autoConcurrency(o.acceleration, to - from, config.fps) : (o.concurrency as number));
  } else if (o.pages !== undefined) {
    segments = splitFrames(from, to, o.pages * (o.segments ?? 1), keyFrameInterval);
    const pages = Math.max(1, Math.min(Math.ceil(segments.length / (o.segments ?? 1)), segments.length));
    jobs = Array.from({ length: pages }, () => []);
    // Runs are cut first, then dealt to the pages in order: page 0 gets the first ones.
    segments.forEach((s, i) => jobs[Math.floor((i * pages) / segments.length)]!.push(s));
    slots = pages;
  } else {
    const wanted = auto ? autoConcurrency(o.acceleration, to - from, config.fps, false) : (o.concurrency as number);
    segments = splitFrames(from, to, wanted, keyFrameInterval);
    jobs = [segments];
    slots = 1;
  }
  const pooled = fixed ? [] : project.startTabs(jobs.length);

  mkdirSync(dirname(resolve(o.output)), { recursive: true });
  const audioChunks: WireChunk[] = [];
  // Segment `next` is muxed as it arrives; later ones wait in memory (a few MB) until it is done.
  let muxer: Promise<Muxer> | null = null;
  let queue = Promise.resolve();
  let next = 0;
  const held: WireChunk[][] = segments.map(() => []);
  const done: boolean[] = segments.map(() => false);
  const write = (chunks: WireChunk[]) => {
    queue = queue.then(async () => {
      if (!chunks.length) return;
      muxer ??= (async () => {
        const audio = await audioJob;
        const description = chunks[0]!.description;
        if (!description && !webm) throw new Error("reel: the first chunk has no avcC record");
        const m = await createMuxer(
          o.output,
          {
            codec: webm ? vp9Codec(config.width, config.height, config.fps) : avcCodec(config.width, config.height, config.fps),
            width: config.width,
            height: config.height,
            fps: config.fps,
            description,
            container: webm ? "webm" : "mp4",
            alpha: webm && chunks.some((c) => c.alpha),
          },
          audio.report,
        );
        if (audio.report) await m.addAudio(audio.chunks);
        return m;
      })();
      await (await muxer).addVideo(chunks);
    });
    // Awaited below; a failure before that must not count as an unhandled rejection.
    queue.catch(() => {});
    return queue;
  };
  const advance = () => {
    while (next < segments.length && done[next]) {
      next++;
      if (next < segments.length) {
        const ready = held[next]!.splice(0);
        void write(ready);
      }
    }
  };
  let encodedFrames = 0;
  let lastProgressAt = 0;
  const sink = async (chunks: WireChunk[]) => {
    if (o.signal?.aborted) return;
    const now: WireChunk[] = [];
    let videoCount = 0;
    for (const c of chunks) {
      if (c.segment < 0) audioChunks.push(c);
      else {
        videoCount++;
        if (c.segment === next) now.push(c);
        else held[c.segment]!.push(c);
      }
    }
    if (videoCount && o.onProgress) {
      encodedFrames = Math.min(totalFrames, encodedFrames + videoCount);
      const t = performance.now();
      if (t - lastProgressAt >= 80 || encodedFrames >= totalFrames) {
        lastProgressAt = t;
        o.onProgress({ phase: "encoding", encodedFrames, totalFrames });
      }
    }
    if (now.length) await write(now);
  };
  const opened: ReelTab[] = [];
  // The audio is mixed in the first page. In a deterministic render that is the page that read
  // the config, and the runs then all get fresh pages.
  const audioTab = fixed ? configTab : pooled[0]!;
  const audioJob: Promise<{ report: PageAudioReport | null; chunks: WireChunk[] }> = (async () => {
    if (!config.audio) return { report: null, chunks: [] };
    // Audio packets come through the same binding as video, marked segment -1.
    const first = await audioTab;
    first.sink = sink;
    const report = await project.call<PageAudioReport | null>(first, `audio(${from}, ${to}, ${o.audioBitrate ?? 192e3}, ${webm})`);
    return { report, chunks: audioChunks.splice(0) };
  })();
  // Prevent an unhandled rejection if video encoding fails or aborts before `await audioJob`.
  audioJob.catch(() => {});

  const encode = async (tab: ReelTab, job: Segment[]): Promise<PageVideoReport> => {
    tab.sink = sink;
    const options: VideoEncodeOptions = {
      acceleration: o.acceleration,
      bitrate,
      ...(webm ? { codec: "vp9" as const, alpha: o.alpha } : {}),
      keyFrameInterval,
      origin: from,
      segments: job,
      queue: o.queue,
      content: o.content,
    };
    const r = await project.call<PageVideoReport>(tab, `render(${JSON.stringify(options)})`);
    for (const s of job) done[s.index] = true;
    advance();
    return r;
  };

  const reports: PageVideoReport[] = [];
  let pagesUsed = 0;
  const onAbort = () => {
    for (const t of opened) void project.closeTab(t);
    for (const t of early.splice(0)) void t.then((x) => project.closeTab(x), () => {});
  };
  o.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    if (fixed) {
      // Each slot takes the next run, encodes it in a fresh page and closes the page.
      let taken = 0;
      let firstTake = !config.audio;
      await Promise.all(
        Array.from({ length: slots }, async () => {
          for (let j = taken++; j < jobs.length; j = taken++) {
            checkAborted();
            const reuse = firstTake;
            firstTake = false;
            const head = early.shift();
            const tab = await (reuse ? project.takeTab() : (head ?? project.openTab()));
            if (reuse && head) early.unshift(head);
            opened.push(tab);
            pagesUsed++;
            reports.push(await encode(tab, jobs[j]!));
            tab.sink = null;
            await project.closeTab(tab);
          }
        }),
      );
      for (const t of early.splice(0)) void t.then((x) => project.closeTab(x), () => {});
    } else {
      pagesUsed = jobs.length;
      reports.push(
        ...(await Promise.all(
          pooled.map(async (ready, p) => {
            const tab = await ready;
            checkAborted();
            opened.push(tab);
            return encode(tab, jobs[p]!);
          }),
        )),
      );
    }
    checkAborted();
    await audioJob;
    await queue;
    checkAborted();
  } catch (err) {
    // Pages may still be mixing audio or sending chunks: let that settle before the file goes.
    await Promise.allSettled([audioJob, queue]);
    if (muxer) {
      await (muxer as Promise<Muxer>).then((m) => m.cancel()).catch(() => {});
      // Only a file this render began to write; before that it is an earlier one, still whole.
      if (o.signal?.aborted) rmSync(o.output, { force: true });
    }
    checkAborted();
    throw err;
  } finally {
    o.signal?.removeEventListener("abort", onAbort);
    for (const t of opened) t.sink = null;
    if (config.audio) void audioTab.then((t) => (t.sink = null), () => {});
    if (fixed) {
      for (const t of opened) void project.closeTab(t);
      for (const t of early.splice(0)) void t.then((x) => project.closeTab(x), () => {});
    }
  }
  const descriptions = new Set(reports.map((r) => r.description));
  if (descriptions.size > 1) {
    throw new ReelError("render-failed", "the pages' encoders wrote different stream headers (SPS/PPS), which one file cannot hold", {
      hint: "Render with --concurrency 1.",
    });
  }
  if (!muxer) throw new Error("reel: no frame was encoded");
  o.onProgress?.({ phase: "muxing", encodedFrames: totalFrames, totalFrames });
  await (await (muxer as Promise<Muxer>)).finish();
  lap("draw+encode");
  const audio = (await audioJob).report;
  return {
    output: o.output,
    report: {
      format: webm ? "webm" : "mp4",
      frames: to - from,
      codec: reports[0]!.codec,
      ...(webm ? { alpha: reports.some((r) => r.alpha) } : {}),
      audio: audio ? audio.codecString : null,
      width: config.width,
      height: config.height,
      concurrency: fixed ? slots : segments.length,
      pages: pagesUsed,
      segments: Math.max(...jobs.map((p) => p.length)),
      deterministic: fixed,
      content: reports[0]!.content,
      drawMs: reports.map((r) => r.drawMs),
      encodeMs: reports.map((r) => r.encodeMs),
    },
    warnings: [...new Set(reports.flatMap((r) => r.warnings))],
    timings,
  };
}

export interface StillOptions {
  output: string;
  frame: number;
  /** A JPEG or WebP's quality preset (default 0.92, as `high`); a PNG is lossless. */
  quality?: Quality;
}

export interface StillResult {
  output: string;
  frame: number;
  warnings: string[];
  timings: Timings;
}

const imageTypes: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

function imageType(output: string, what: string): string {
  const type = imageTypes[extname(output).toLowerCase()];
  if (!type) throw new ReelError("output-invalid", `${what} is .png, .jpg or .webp (got ${output})`);
  return type;
}

export async function renderStill(project: Project, o: StillOptions, timings: Timings = {}): Promise<StillResult> {
  const lap = stopwatch(timings);
  const [tab] = await project.tabs(1);
  lap("page ready");
  const frame = Math.max(0, Math.min(Math.round(o.frame), tab!.config.durationInFrames - 1));
  const type = imageType(o.output, "a still");
  const token = randomUUID();
  const file = project.server.expectUpload(token);
  const url = `${project.server.url}__reel/upload/${token}`;
  const r = await project.call<{ warnings: string[] }>(tab!, `still(${frame}, ${JSON.stringify(type)}, ${imageQuality(o.quality, 0.92)}, ${JSON.stringify(url)})`);
  const data = await file;
  lap("draw");
  mkdirSync(dirname(resolve(o.output)), { recursive: true });
  writeFileSync(o.output, data);
  lap("write");
  return { output: o.output, frame, warnings: r.warnings, timings };
}

export interface SheetOptions {
  output: string;
  /** Frames `from` to `to - 1` (default the whole video). */
  from?: number;
  to?: number;
  /** Tiles spread evenly over the range (default 12), or one every `every` frames. */
  count?: number;
  every?: number;
  /** Exactly these frames (overrides the rest). */
  frames?: number[];
  columns?: number;
  /** Width of a tile in pixels (default 480). */
  tileWidth?: number;
  /** Title-safe guides on each tile (share of the picture, 0 for none). */
  guides?: number;
  /** Draws frames with a failed asset or a text that does not fit, instead of failing (check --sheet). */
  lenient?: boolean;
}

export interface SheetResult {
  output: string;
  frames: number[];
  columns: number;
  warnings: string[];
  timings: Timings;
}

/** Renders a contact sheet: a grid of frames with their numbers, as one image. */
export async function renderSheet(project: Project, o: SheetOptions, timings: Timings = {}): Promise<SheetResult> {
  const lap = stopwatch(timings);
  const [tab] = await project.tabs(1);
  lap("page ready");
  const total = tab!.config.durationInFrames;
  const frames = o.frames?.length
    ? o.frames.map((f) => Math.max(0, Math.min(total - 1, Math.round(f))))
    : sheetFrames(Math.max(0, o.from ?? 0), Math.min(total, o.to ?? total), o);
  if (!frames.length) throw new ReelError("usage", `no frames for the sheet (the video has ${total})`);
  const columns = o.columns ?? (frames.length <= 4 ? frames.length : frames.length <= 9 ? 3 : 4);
  const type = imageType(o.output, "a sheet");
  const token = randomUUID();
  const file = project.server.expectUpload(token);
  const url = `${project.server.url}__reel/upload/${token}`;
  const sheet = { frames, columns, tileWidth: o.tileWidth ?? 480, guides: o.guides ?? 0, lenient: o.lenient === true };
  const r = await project.call<{ warnings: string[] }>(
    tab!,
    `sheet(${JSON.stringify(sheet)}, ${JSON.stringify(type)}, 0.9, ${JSON.stringify(url)})`,
  );
  const data = await file;
  lap("draw");
  mkdirSync(dirname(resolve(o.output)), { recursive: true });
  writeFileSync(o.output, data);
  lap("write");
  return { output: o.output, frames, columns, warnings: r.warnings, timings };
}

function abortError(): Error {
  const err = new Error("render cancelled");
  err.name = "AbortError";
  return err;
}

/**
 * Draws `frames` in one page and hands each image to `take` in order, as it arrives over HTTP
 * (`FramesOptions`): PNG files, or RGBA pixels. A failure in the page ends the wait at once.
 */
async function drawFrames(
  project: Project,
  tab: ReelTab,
  o: Omit<FramesOptions, "upload">,
  take: (i: number, data: Buffer) => void,
  signal?: AbortSignal,
): Promise<string[]> {
  const token = randomUUID();
  const files = o.frames.map((_, i) => project.server.expectUpload(`${token}-${i}`));
  const upload = `${project.server.url}__reel/upload/${token}`;
  const call = project.call<{ warnings: string[] }>(tab, `frames(${JSON.stringify({ ...o, upload })})`);
  call.catch(() => {});
  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) throw abortError();
    const file = files[i]!;
    take(i, await Promise.race([file, call.then(() => file)]));
  }
  return (await call).warnings;
}

/** An animated GIF or a PNG sequence: frames drawn in one page, written here as they come. */
async function renderFrames(project: Project, o: VideoOptions, timings: Timings): Promise<RenderResult> {
  const lap = stopwatch(timings);
  if (o.signal?.aborted) throw abortError();
  const gif = o.format === "gif";
  const [tab] = await project.tabs(1);
  lap("page ready");
  const config = tab!.config;
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(o.to ?? config.durationInFrames, config.durationInFrames);
  if (!(to > from)) throw new ReelError("usage", `no frames to render (${from} to ${to}; the video has ${config.durationInFrames})`);
  const scale = o.scale ?? (gif ? Math.min(1, 640 / config.width) : 1);
  const size = scaledSize(config.width, config.height, scale);
  const picked = gif
    ? gifFrames(from, to, config.fps, o.fps ?? Math.min(15, config.fps))
    : { frames: Array.from({ length: to - from }, (_, i) => from + i), delays: [] };
  const totalFrames = picked.frames.length;
  o.onProgress?.({ phase: "preparing", encodedFrames: 0, totalFrames });
  let writer: GifWriter | null = null;
  const out = resolve(o.output);
  if (gif) {
    mkdirSync(dirname(out), { recursive: true });
    writer = new GifWriter(out, { width: size.width, height: size.height, colors: gifColors(o.quality ?? "high") });
  } else {
    mkdirSync(out, { recursive: true });
    // Frames of an earlier, longer render must not stay among the new ones: only reel's own names go.
    for (const f of readdirSync(out)) if (/^frame-\d+\.png$/.test(f)) rmSync(join(out, f), { force: true });
  }
  const last = picked.frames.at(-1)!;
  let done = 0;
  let lastProgressAt = 0;
  const t0 = performance.now();
  let warnings: string[];
  try {
    warnings = await drawFrames(
      project,
      tab!,
      { frames: picked.frames, width: size.width, height: size.height, type: gif ? "rgba" : "image/png" },
      (i, data) => {
        if (writer) writer.addFrame(data, picked.delays[i]!);
        else writeFileSync(join(out, sequenceName(picked.frames[i]!, last)), data);
        done++;
        const now = performance.now();
        if (now - lastProgressAt >= 80 || done === totalFrames) {
          lastProgressAt = now;
          o.onProgress?.({ phase: "encoding", encodedFrames: done, totalFrames });
        }
      },
      o.signal,
    );
  } catch (err) {
    writer?.cancel();
    if (gif && o.signal?.aborted) rmSync(out, { force: true });
    throw err;
  }
  o.onProgress?.({ phase: "writing", encodedFrames: totalFrames, totalFrames });
  writer?.finish();
  const ms = Math.round(performance.now() - t0);
  lap("draw+write");
  return {
    output: o.output,
    report: {
      format: gif ? "gif" : "png",
      frames: totalFrames,
      codec: gif ? "gif" : "png",
      audio: null,
      width: size.width,
      height: size.height,
      concurrency: 1,
      pages: 1,
      segments: 1,
      deterministic: true,
      content: o.content ?? "default",
      drawMs: [ms],
      encodeMs: [ms],
    },
    warnings,
    timings,
  };
}
