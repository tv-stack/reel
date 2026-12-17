// Draws frames and encodes them with WebCodecs. Used by the CLI's page (chunks go to Node) and by
// `renderToBlob` (chunks go to a muxer in the page).
import type { MountedStage } from "../draw/stage.ts";
import { avcCodec, vp9Codec } from "../shared/codec.ts";
import type { VideoContent } from "../core/composition.ts";
import type { Segment } from "../shared/segments.ts";

/** Which encoder: `hardware` (VideoToolbox on macOS), `software` (OpenH264), or `auto` (the browser picks). */
export type Acceleration = "hardware" | "software" | "auto";

/** The video codec: H.264 for MP4, VP9 for WebM. */
export type VideoCodec = "avc" | "vp9";


export interface VideoEncodeOptions {
  acceleration: Acceleration;
  /** Bits per second. */
  bitrate: number;
  /** A key frame every this many frames (counted from `origin`). */
  keyFrameInterval: number;
  /** The frame at time 0 of the file. */
  origin: number;
  /** The runs to encode, each with its own encoder, all at the same time. */
  segments: Segment[];
  /** Encoded frames an encoder may hold before drawing waits. Default 4. */
  queue?: number;
  /** What the encoder is tuned for (see `CompositionConfig.content`). Default `default`. */
  content?: VideoContent;
  /** H.264 (the default) or VP9. */
  codec?: VideoCodec;
  /**
   * VP9 only: keep the picture's transparency. A second encoder encodes the alpha channel as the
   * brightness of a gray picture, and each frame carries it as side data (WebM's BlockAdditions).
   */
  alpha?: boolean;
}

/** One encoded frame. */
export interface EncodedFrame {
  segment: number;
  data: Uint8Array;
  key: boolean;
  /** Microseconds. */
  timestamp: number;
  duration: number;
  /** The avcC record, on the first frame of a segment that has it. */
  description?: Uint8Array;
  /** The encoded alpha picture of this frame (VP9 with `alpha`). */
  alpha?: Uint8Array;
}

export interface VideoEncodeResult {
  frames: number;
  codec: string;
  /** The avcC record of the stream (the same for every segment). */
  description: Uint8Array | null;
  /** Milliseconds spent posing and drawing (not waiting for the encoders). */
  drawMs: number;
  encodeMs: number;
}

/** The encoder config of a video, checked against the browser. */
export async function videoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  acceleration: Acceleration,
  content: VideoContent = "default",
  kind: VideoCodec = "avc",
): Promise<VideoEncoderConfig> {
  const codec = kind === "vp9" ? vp9Codec(width, height, fps) : avcCodec(width, height, fps);
  // Checked here, not in defineComposition: the core stays small, and every render passes here.
  if (content !== "default" && content !== "detail") {
    throw Object.assign(new Error(`composition: content is "default" or "detail" (got ${JSON.stringify(content)})`), {
      code: "composition-invalid",
    });
  }
  const config: VideoEncoderConfig = {
    codec,
    width,
    height,
    framerate: fps,
    bitrate,
    bitrateMode: "variable",
    latencyMode: "quality",
    ...(kind === "avc" ? { avc: { format: "avc" as const } } : {}),
    hardwareAcceleration:
      acceleration === "hardware" ? "prefer-hardware" : acceleration === "software" ? "prefer-software" : "no-preference",
    // Screen content: OpenH264 switches to its screen-content mode, which keeps edges and flat
    // colors for far fewer bits and holds a quality rather than the bitrate on simple scenes.
    ...(content === "detail" ? { contentHint: "detail" } : {}),
  };
  const support = await VideoEncoder.isConfigSupported(config);
  if (!support.supported) throw new Error(`reel: this browser cannot encode ${codec} (${acceleration})`);
  return config;
}

const bytesOf = (d: AllowSharedBufferSource) =>
  ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();

/**
 * Encodes the segments of `o`, each with its own encoder, all at the same time: each segment is
 * its own loop, and the loops take turns on the one canvas (a frame is drawn and handed to its
 * encoder before the next loop draws). `emit` gets each segment's frames in order, in batches.
 */
export async function encodeVideo(
  stage: MountedStage,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  o: VideoEncodeOptions,
  emit: (frames: EncodedFrame[]) => void | Promise<void>,
): Promise<VideoEncodeResult> {
  const { width, height, fps } = stage.config;
  const config = await videoConfig(width, height, fps, o.bitrate, o.acceleration, o.content, o.codec ?? "avc");
  const queue = o.queue ?? 4;
  const frameUs = 1e6 / fps;
  let failed: Error | null = null;
  const sends: Promise<void>[] = [];
  const descriptions: Uint8Array[] = [];
  let drawMs = 0;
  // The canvas is drawn by one loop at a time: a frame is posed, drawn and copied into a
  // VideoFrame before the next loop draws.
  let canvasFree: Promise<void> = Promise.resolve();
  const alpha = o.alpha === true && o.codec === "vp9";
  // With alpha, the pixels are read once through a 2D canvas: straight (not premultiplied) colors
  // for the color picture, and the alpha channel as the gray of a second one.
  const reader = alpha ? readerOf(width, height) : null;
  const drawFrame = (f: number): Promise<{ color: VideoFrame; alpha: VideoFrame | null }> => {
    const turn = canvasFree.then(async () => {
      const d0 = performance.now();
      await stage.draw(f);
      const timing = { timestamp: Math.round((f - o.origin) * frameUs), duration: Math.round(frameUs) };
      let frames: { color: VideoFrame; alpha: VideoFrame | null };
      if (reader) {
        frames = reader(canvas, timing);
      } else {
        // The canvas goes to the encoder as it is: the browser reads it back once, as the encoder
        // needs it. (Converting to I420 on the GPU and reading that back was slower here.)
        frames = { color: new VideoFrame(canvas, timing), alpha: null };
      }
      drawMs += performance.now() - d0;
      return frames;
    });
    canvasFree = turn.then(
      () => {},
      () => {},
    );
    return turn;
  };

  async function encodeSegment(seg: Segment): Promise<void> {
    let batch: EncodedFrame[] = [];
    const flush = () => {
      if (batch.length) sends.push(Promise.resolve(emit(batch)));
      batch = [];
    };
    let first = true;
    // With alpha, a frame goes out once both its pictures are encoded (each encoder keeps order).
    const colors: EncodedFrame[] = [];
    const alphas: Uint8Array[] = [];
    const pair = () => {
      while (colors.length && (!alpha || alphas.length)) {
        const frame = colors.shift()!;
        if (alpha) frame.alpha = alphas.shift();
        batch.push(frame);
        if (batch.length >= 15) flush();
      }
    };
    const fail = (e: unknown) => {
      failed = e instanceof Error ? e : new Error(String(e));
    };
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        const d = meta?.decoderConfig?.description;
        let fresh: Uint8Array | undefined;
        // The avcC record goes out once per segment, on its first frame.
        if (d && first) {
          fresh = bytesOf(d);
          descriptions.push(fresh);
          first = false;
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        colors.push({
          segment: seg.index,
          data,
          key: chunk.type === "key",
          timestamp: chunk.timestamp,
          duration: chunk.duration ?? Math.round(frameUs),
          description: fresh,
        });
        pair();
      },
      error: fail,
    });
    encoder.configure(config);
    const alphaEncoder = alpha
      ? new VideoEncoder({
          output(chunk) {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            alphas.push(data);
            pair();
          },
          error: fail,
        })
      : null;
    alphaEncoder?.configure(config);
    for (let f = seg.from; f < seg.to; f++) {
      if (failed) throw failed;
      const frame = await drawFrame(f);
      const keyFrame = f === seg.from || (f - o.origin) % o.keyFrameInterval === 0;
      encoder.encode(frame.color, { keyFrame });
      frame.color.close();
      if (frame.alpha) {
        alphaEncoder!.encode(frame.alpha, { keyFrame });
        frame.alpha.close();
      }
      // Keep a few frames in flight, not the whole video.
      for (const e of alphaEncoder ? [encoder, alphaEncoder] : [encoder]) {
        while (e.encodeQueueSize > queue) {
          await new Promise<void>((r) => e.addEventListener("dequeue", () => r(), { once: true }));
        }
      }
    }
    await Promise.all([encoder.flush(), alphaEncoder?.flush()]);
    encoder.close();
    alphaEncoder?.close();
    pair();
    flush();
  }

  const t0 = performance.now();
  // The first failure stops every loop (each looks at `failed` before its next frame).
  await Promise.all(
    o.segments.map((s) =>
      encodeSegment(s).catch((e: unknown) => {
        failed ??= e instanceof Error ? e : new Error(String(e));
      }),
    ),
  );
  if (failed) throw failed;
  await Promise.all(sends);
  const description = descriptions[0] ?? null;
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  if (description && descriptions.some((d) => !same(d, description))) {
    throw new Error("reel: the encoders wrote different stream headers (SPS/PPS); render with --concurrency 1");
  }
  return {
    frames: o.segments.reduce((n, s) => n + s.to - s.from, 0),
    codec: config.codec,
    description,
    drawMs: Math.round(drawMs),
    encodeMs: Math.round(performance.now() - t0),
  };
}

/**
 * Reads a drawn canvas through a 2D canvas: the colors as an RGBX picture (straight, so a half
 * transparent edge keeps its color), and the alpha channel as the luma of an I420 picture with
 * neutral chroma, which is how WebM carries transparency.
 */
function readerOf(width: number, height: number) {
  const scratch = new OffscreenCanvas(width, height);
  const ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  const cw = Math.ceil(width / 2);
  const ch = Math.ceil(height / 2);
  const planes = new Uint8Array(width * height + 2 * cw * ch);
  planes.fill(128, width * height);
  return (canvas: HTMLCanvasElement | OffscreenCanvas, timing: { timestamp: number; duration: number }) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    for (let i = 0, p = 3; i < width * height; i++, p += 4) planes[i] = rgba[p]!;
    return {
      color: new VideoFrame(rgba, { format: "RGBX", codedWidth: width, codedHeight: height, ...timing }),
      alpha: new VideoFrame(planes, { format: "I420", codedWidth: width, codedHeight: height, ...timing }),
    };
  };
}
