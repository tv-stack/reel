// Drives headless Chromium: bundles the composition, opens it, and either encodes the whole
// video in the page (chunks stream back and are muxed here) or draws one frame to a PNG.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import type { EncodeOptions, ReelPage, RenderReport, WireChunk } from "../browser/runtime.ts";
import { avcCodec } from "../shared/codec.ts";
import { bundle } from "./bundle.ts";
import { createMuxer, type Muxer } from "./mux.ts";
import { serve } from "./server.ts";

export interface OpenOptions {
  entry: string;
  publicDir: string | null;
  cacheDir: string;
  /** A Chrome or Chromium binary; default Playwright's Chromium. */
  executablePath?: string;
  /** Prints what each step costs. */
  verbose?: boolean;
}

export interface Timings {
  [step: string]: number;
}

/** Chromium flags: the GPU on (ANGLE on Metal on macOS) even when headless. */
const gpuArgs = [
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  "--enable-gpu-rasterization",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
];

interface Session {
  browser: Browser;
  page: Page;
  config: ReelPage["config"];
  timings: Timings;
  onChunks(fn: (chunks: WireChunk[]) => Promise<void>): void;
  close(): Promise<void>;
}

async function open(o: OpenOptions): Promise<Session> {
  const timings: Timings = {};
  let t = performance.now();
  const lap = (name: string) => {
    const now = performance.now();
    timings[name] = Math.round(now - t);
    t = now;
  };
  const [built, browser] = await Promise.all([
    bundle(o.entry, o.cacheDir),
    chromium.launch({ headless: true, args: gpuArgs, executablePath: o.executablePath }),
  ]);
  lap(built.cached ? "bundle+launch (bundle cached)" : "bundle+launch");
  const server = await serve(built.code, o.publicDir ? resolve(o.publicDir) : null);
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  let sink: ((chunks: WireChunk[]) => Promise<void>) | null = null;
  await page.exposeFunction("__reelEmit", (chunks: WireChunk[]) => (sink ? sink(chunks) : undefined));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.url);
  try {
    await page.waitForFunction(
      () => !!window.__reel || !!(window as unknown as { __reelError?: string }).__reelError,
      undefined,
      { timeout: 60_000, polling: 5 },
    );
  } catch (e) {
    throw new Error(`reel: the page did not start: ${errors.join("\n") || String(e)}`);
  }
  const failure = await page.evaluate(() => (window as unknown as { __reelError?: string }).__reelError);
  if (failure) throw new Error(`reel: setup failed in the page:\n${failure}`);
  const config = await page.evaluate(() => window.__reel!.config);
  lap("page ready");
  return {
    browser,
    page,
    config,
    timings,
    onChunks: (fn) => {
      sink = fn;
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

export interface RenderOptions extends OpenOptions {
  output: string;
  acceleration: EncodeOptions["acceleration"];
  bitrate: number;
  from?: number;
  to?: number;
}

export interface RenderResult {
  output: string;
  report: RenderReport;
  timings: Timings;
}

export async function renderVideo(o: RenderOptions): Promise<RenderResult> {
  const t0 = performance.now();
  const s = await open(o);
  try {
    const { config } = s;
    const from = o.from ?? 0;
    const to = Math.min(o.to ?? config.durationInFrames, config.durationInFrames);
    mkdirSync(dirname(resolve(o.output)), { recursive: true });
    let muxer: Muxer | null = null;
    // Batches are muxed one after another, in the order the page sent them.
    let queue = Promise.resolve();
    s.onChunks((chunks) => {
      queue = queue.then(async () => {
        muxer ??= await createMuxer(o.output, {
          codec: avcCodec(config.width, config.height, config.fps),
          width: config.width,
          height: config.height,
          fps: config.fps,
        });
        await muxer.add(chunks);
      });
      return queue;
    });
    const t = performance.now();
    const options: EncodeOptions = {
      acceleration: o.acceleration,
      bitrate: o.bitrate,
      keyFrameInterval: config.fps * 2,
      from,
      to,
    };
    const report = await s.page.evaluate((opts) => window.__reel!.render(opts), options);
    await queue;
    if (!muxer) throw new Error("reel: no frame was encoded");
    await (muxer as Muxer).finish();
    s.timings["draw+encode"] = Math.round(performance.now() - t);
    s.timings.total = Math.round(performance.now() - t0);
    return { output: o.output, report, timings: s.timings };
  } finally {
    await s.close();
  }
}

export interface StillOptions extends OpenOptions {
  output: string;
  frame: number;
}

export async function renderStill(o: StillOptions): Promise<{ output: string; timings: Timings }> {
  const t0 = performance.now();
  const s = await open(o);
  try {
    const t = performance.now();
    const frame = Math.max(0, Math.min(o.frame, s.config.durationInFrames - 1));
    const png = await s.page.evaluate((f) => window.__reel!.still(f), frame);
    mkdirSync(dirname(resolve(o.output)), { recursive: true });
    writeFileSync(o.output, Buffer.from(png, "base64"));
    s.timings.draw = Math.round(performance.now() - t);
    s.timings.total = Math.round(performance.now() - t0);
    return { output: o.output, timings: s.timings };
  } finally {
    await s.close();
  }
}
