// Renders with an open composition: a video (pages encode runs of frames in parallel; chunks
// stream back and are muxed here in order) or a still (one frame to an image file).
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import type { Acceleration, VideoEncodeOptions } from "../browser/encode.ts";
import type { PageAudioReport, PageVideoReport, WireChunk } from "../browser/runtime.ts";
import { avcCodec } from "../shared/codec.ts";
import { splitFrames, type Segment } from "../shared/segments.ts";
import { createMuxer, loadMuxer, type Muxer } from "./mux.ts";
import { stopwatch, type Project, type Timings } from "./session.ts";

export interface VideoOptions {
  output: string;
  acceleration: Acceleration;
  bitrate: number;
  /** Audio bits per second. Default 192k. */
  audioBitrate?: number;
  /** Pages (browser processes) encoding at the same time. */
  pages: number;
  /** Encoders per page. */
  segments: number;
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

export async function renderVideo(project: Project, o: VideoOptions, timings: Timings = {}): Promise<RenderResult> {
  const lap = stopwatch(timings);
  void loadMuxer();
  // Every page starts at once; the first one's config cuts the frames.
  const opened = await project.tabs(Math.max(1, o.pages));
  const config = opened[0]!.config;
  const from = Math.max(0, o.from ?? 0);
  const to = Math.min(o.to ?? config.durationInFrames, config.durationInFrames);
  if (!(to > from)) throw new Error(`reel: no frames to render (${from} to ${to})`);
  const keyFrameInterval = Math.round(config.fps * 2);
  // Segments are cut first, then dealt to the pages in order: page 0 gets the first ones.
  const segments = splitFrames(from, to, Math.max(1, o.pages) * Math.max(1, o.segments), keyFrameInterval);
  const pages = Math.min(Math.max(1, o.pages), segments.length);
  const perPage: Segment[][] = Array.from({ length: pages }, () => []);
  segments.forEach((s, i) => perPage[Math.floor((i * pages) / segments.length)]!.push(s));
  const tabs = opened.slice(0, pages);
  lap("pages ready");
  if (process.env.REEL_DEBUG) console.error(tabs.map((t) => t.timings));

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
  for (const t of tabs) t.sink = sink;
  const audioJob: Promise<{ report: PageAudioReport | null; chunks: WireChunk[] }> = (async () => {
    if (!config.audio) return { report: null, chunks: [] };
    const t = performance.now();
    // Audio packets come through the same binding as video, marked segment -1.
    const report = await tabs[0]!.page.evaluate<PageAudioReport | null>(
      `window.__reel.audio(${from}, ${to}, ${o.audioBitrate ?? 192e3})`,
    );
    if (process.env.REEL_DEBUG) console.error("audio ms", Math.round(performance.now() - t));
    return { report, chunks: audioChunks.splice(0) };
  })();

  let reports: PageVideoReport[];
  try {
    reports = await Promise.all(
      tabs.map(async (tab, p) => {
        const options: VideoEncodeOptions = {
          acceleration: o.acceleration,
          bitrate: o.bitrate,
          keyFrameInterval,
          origin: from,
          segments: perPage[p]!,
          queue: o.queue,
        };
        const r = await tab.page.evaluate<PageVideoReport>(`window.__reel.render(${JSON.stringify(options)})`);
        for (const s of perPage[p]!) done[s.index] = true;
        advance();
        return r;
      }),
    );
    await audioJob;
    await queue;
  } finally {
    for (const t of tabs) t.sink = null;
  }
  const descriptions = new Set(reports.map((r) => r.description));
  if (descriptions.size > 1) {
    throw new Error("reel: the pages' encoders wrote different stream headers; render with --pages 1");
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
      pages,
      segments: segments.length,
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

export async function renderStill(project: Project, o: StillOptions, timings: Timings = {}): Promise<StillResult> {
  const lap = stopwatch(timings);
  const [tab] = await project.tabs(1);
  lap("page ready");
  const frame = Math.max(0, Math.min(Math.round(o.frame), tab!.config.durationInFrames - 1));
  const type = imageTypes[extname(o.output).toLowerCase()];
  if (!type) throw new Error(`reel: a still is .png, .jpg or .webp (got ${o.output})`);
  const token = randomUUID();
  const file = project.server.expectUpload(token);
  const url = `${project.server.url}__reel/upload/${token}`;
  const r = await tab!.page.evaluate<{ warnings: string[] }>(
    `window.__reel.still(${frame}, ${JSON.stringify(type)}, 0.92, ${JSON.stringify(url)})`,
  );
  const data = await file;
  lap("draw");
  mkdirSync(dirname(resolve(o.output)), { recursive: true });
  writeFileSync(o.output, data);
  lap("write");
  return { output: o.output, frame, warnings: r.warnings, timings };
}
