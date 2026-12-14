// Renders with an open composition: a video (pages encode runs of frames in parallel; chunks
// stream back and are muxed here in order) or a still (one frame to an image file).
import { randomUUID } from "node:crypto";
import { availableParallelism, totalmem } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import type { Acceleration, VideoEncodeOptions } from "../browser/encode.ts";
import type { PageAudioReport, PageVideoReport, WireChunk } from "../browser/runtime.ts";
import { avcCodec } from "../shared/codec.ts";
import { splitFrames, type Segment } from "../shared/segments.ts";
import { createMuxer, loadMuxer, type Muxer } from "./mux.ts";
import { stopwatch, type Project, type ReelTab, type Timings } from "./session.ts";
import { ReelError } from "./errors.js";
import { sheetFrames } from "../shared/frames.ts";

export interface VideoOptions {
  output: string;
  acceleration: Acceleration;
  bitrate: number;
  /** Audio bits per second. Default 192k. */
  audioBitrate?: number;
  /**
   * Runs of frames encoded at the same time, each in its own page (a browser renderer process)
   * with one encoder, then joined into one file without encoding again. A number, or "auto"
   * (the default): see {@link autoConcurrency}.
   */
  concurrency?: number | "auto";
  /** Pages, overriding `concurrency` (with `segments`). */
  pages?: number;
  /**
   * Encoders per page (default 1). More than one shares a page's canvas; it is a little faster
   * on short videos, but the encoders of one process then do not give the same bits twice.
   */
  segments?: number;
  from?: number;
  to?: number;
  /** See `VideoEncodeOptions.queue`. */
  queue?: number;
}

export interface VideoReport {
  frames: number;
  codec: string;
  audio: string | null;
  width: number;
  height: number;
  /** The runs encoded at the same time (pages times encoders per page). */
  concurrency: number;
  pages: number;
  segments: number;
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

/**
 * How many runs to encode at once when none is asked for. Software: half the logical cores (the
 * encoders, not the drawing, are the limit; on 8 cores 4 is as fast as more), at most 8 and one
 * per 1.5 GB of memory (a page holds the composition's images). Hardware: 1 (the GPU's media
 * engine is shared: more encoders only queue on it, at the same frames per second). Never more
 * than one run per 2 seconds of video (a run starts on a key frame), nor more than one per 5 s
 * for a short video, where starting a page costs more than it saves.
 */
export function autoConcurrency(acceleration: Acceleration, frames: number, fps: number): number {
  const cpu = Math.max(1, Math.floor(availableParallelism() / 2));
  const memory = Math.max(1, Math.floor(totalmem() / 1.5e9));
  const machine = acceleration === "hardware" ? 1 : Math.min(cpu, memory, 8);
  const seconds = frames / fps;
  return Math.max(1, Math.min(machine, Math.ceil(seconds / 5), Math.ceil(seconds / 2)));
}

export async function renderVideo(project: Project, o: VideoOptions, timings: Timings = {}): Promise<RenderResult> {
  const lap = stopwatch(timings);
  void loadMuxer();
  // The first page's config cuts the frames. Pages asked for by number start loading with it, and
  // in software auto a second one does too (every video longer than 5 s uses at least two).
  const early =
    typeof o.concurrency === "number" && o.pages === undefined
      ? o.concurrency
      : o.acceleration !== "hardware" && o.pages === undefined && autoConcurrency(o.acceleration, Infinity, 1) > 1
        ? 2
        : 1;
  const config = await project.startTabs(Math.max(1, early))[0]!.then((t) => t.config);
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(o.to ?? config.durationInFrames, config.durationInFrames);
  if (!(to > from)) throw new ReelError("usage", `no frames to render (${from} to ${to}; the video has ${config.durationInFrames})`);
  const keyFrameInterval = Math.round(config.fps * 2);
  const wanted =
    o.pages !== undefined
      ? o.pages * (o.segments ?? 1)
      : o.concurrency === undefined || o.concurrency === "auto"
        ? autoConcurrency(o.acceleration, to - from, config.fps)
        : o.concurrency * (o.segments ?? 1);
  // Runs are cut first, then dealt to the pages in order: page 0 gets the first ones.
  const segments = splitFrames(from, to, wanted, keyFrameInterval);
  const perPageWanted = o.segments ?? 1;
  const pages = Math.max(1, Math.min(Math.ceil(segments.length / perPageWanted), segments.length));
  const perPage: Segment[][] = Array.from({ length: pages }, () => []);
  segments.forEach((s, i) => perPage[Math.floor((i * pages) / segments.length)]!.push(s));
  // Each page starts on its runs as soon as it is ready; the runs are muxed in order whatever
  // order they finish in.
  const tabs = project.startTabs(pages);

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
        if (!description) throw new Error("reel: the first chunk has no avcC record");
        const m = await createMuxer(
          o.output,
          {
            codec: avcCodec(config.width, config.height, config.fps),
            width: config.width,
            height: config.height,
            fps: config.fps,
            description,
          },
          audio.report,
        );
        if (audio.report) await m.addAudio(audio.chunks);
        return m;
      })();
      await (await muxer).addVideo(chunks);
    });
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
  const sink = async (chunks: WireChunk[]) => {
    const now: WireChunk[] = [];
    for (const c of chunks) {
      if (c.segment < 0) audioChunks.push(c);
      else if (c.segment === next) now.push(c);
      else held[c.segment]!.push(c);
    }
    if (now.length) await write(now);
  };
  const opened: ReelTab[] = [];
  const audioJob: Promise<{ report: PageAudioReport | null; chunks: WireChunk[] }> = (async () => {
    if (!config.audio) return { report: null, chunks: [] };
    // Audio packets come through the same binding as video, marked segment -1.
    const first = await tabs[0]!;
    first.sink = sink;
    const report = await project.call<PageAudioReport | null>(first, `audio(${from}, ${to}, ${o.audioBitrate ?? 192e3})`);
    return { report, chunks: audioChunks.splice(0) };
  })();

  let reports: PageVideoReport[];
  try {
    reports = await Promise.all(
      tabs.map(async (ready, p) => {
        const tab = await ready;
        opened.push(tab);
        tab.sink = sink;
        const options: VideoEncodeOptions = {
          acceleration: o.acceleration,
          bitrate: o.bitrate,
          keyFrameInterval,
          origin: from,
          segments: perPage[p]!,
          queue: o.queue,
        };
        const r = await project.call<PageVideoReport>(tab, `render(${JSON.stringify(options)})`);
        for (const s of perPage[p]!) done[s.index] = true;
        advance();
        return r;
      }),
    );
    await audioJob;
    await queue;
  } finally {
    for (const t of opened) t.sink = null;
    if (config.audio) void tabs[0]!.then((t) => (t.sink = null), () => {});
  }
  const descriptions = new Set(reports.map((r) => r.description));
  if (descriptions.size > 1) {
    throw new ReelError("render-failed", "the pages' encoders wrote different stream headers (SPS/PPS), which one file cannot hold", {
      hint: "Render with --concurrency 1.",
    });
  }
  if (!muxer) throw new Error("reel: no frame was encoded");
  await (await (muxer as Promise<Muxer>)).finish();
  lap("draw+encode");
  const audio = (await audioJob).report;
  return {
    output: o.output,
    report: {
      frames: to - from,
      codec: reports[0]!.codec,
      audio: audio ? audio.codecString : null,
      width: config.width,
      height: config.height,
      concurrency: segments.length,
      pages,
      segments: Math.max(...perPage.map((p) => p.length)),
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
  const r = await project.call<{ warnings: string[] }>(tab!, `still(${frame}, ${JSON.stringify(type)}, 0.92, ${JSON.stringify(url)})`);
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
  const sheet = { frames, columns, tileWidth: o.tileWidth ?? 480, guides: o.guides ?? 0 };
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
