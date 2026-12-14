// Draws frames and encodes them with WebCodecs. Used by the CLI's page (chunks go to Node) and by
// `renderToBlob` (chunks go to a muxer in the page).
import type { MountedStage } from "../draw/stage.ts";
import { avcCodec } from "../shared/codec.ts";
import type { Segment } from "../shared/segments.ts";

/** Which encoder: `hardware` (VideoToolbox on macOS), `software` (OpenH264), or `auto` (the browser picks). */
export type Acceleration = "hardware" | "software" | "auto";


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
): Promise<VideoEncoderConfig> {
  const codec = avcCodec(width, height, fps);
  const config: VideoEncoderConfig = {
    codec,
    width,
    height,
    framerate: fps,
    bitrate,
    bitrateMode: "variable",
    latencyMode: "quality",
    avc: { format: "avc" },
    hardwareAcceleration:
      acceleration === "hardware" ? "prefer-hardware" : acceleration === "software" ? "prefer-software" : "no-preference",
  };
  const support = await VideoEncoder.isConfigSupported(config);
  if (!support.supported) throw new Error(`reel: this browser cannot encode ${codec} (${acceleration})`);
  return config;
}

const bytesOf = (d: AllowSharedBufferSource) =>
  ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice();

/**
 * Encodes the segments of `o`: frames are drawn in turn for each segment, so the encoders work
 * at the same time. `emit` gets each segment's frames in order, in batches.
 */
export async function encodeVideo(
  stage: MountedStage,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  o: VideoEncodeOptions,
  emit: (frames: EncodedFrame[]) => void | Promise<void>,
): Promise<VideoEncodeResult> {
  const { width, height, fps } = stage.config;
  const config = await videoConfig(width, height, fps, o.bitrate, o.acceleration);
  const queue = o.queue ?? 4;
  const frameUs = 1e6 / fps;
  let failed: Error | null = null;
  const sends: Promise<void>[] = [];
  const runs = o.segments.map((seg) => {
    const run = {
      seg,
      description: null as Uint8Array | null,
      batch: [] as EncodedFrame[],
      flush() {
        if (run.batch.length) sends.push(Promise.resolve(emit(run.batch)));
        run.batch = [];
      },
      encoder: new VideoEncoder({
        output(chunk, meta) {
          const d = meta?.decoderConfig?.description;
          let fresh: Uint8Array | undefined;
          if (d && !run.description) fresh = run.description = bytesOf(d);
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          run.batch.push({
            segment: seg.index,
            data,
            key: chunk.type === "key",
            timestamp: chunk.timestamp,
            duration: chunk.duration ?? Math.round(frameUs),
            description: fresh,
          });
          if (run.batch.length >= 15) run.flush();
        },
        error(e) {
          failed = e instanceof Error ? e : new Error(String(e));
        },
      }),
    };
    run.encoder.configure(config);
    return run;
  });

  let drawMs = 0;
  const t0 = performance.now();
  const longest = Math.max(0, ...o.segments.map((s) => s.to - s.from));
  for (let i = 0; i < longest; i++) {
    for (const run of runs) {
      const f = run.seg.from + i;
      if (f >= run.seg.to) continue;
      if (failed) throw failed;
      const d0 = performance.now();
      await stage.draw(f);
      const timestamp = Math.round((f - o.origin) * frameUs);
      const duration = Math.round(frameUs);
      const keyFrame = i === 0 || (f - o.origin) % o.keyFrameInterval === 0;
      // The canvas goes to the encoder as it is: the browser reads it back once, as the encoder
      // needs it. (Converting to I420 on the GPU and reading that back was slower here.)
      const frame = new VideoFrame(canvas, { timestamp, duration });
      run.encoder.encode(frame, { keyFrame });
      frame.close();
      drawMs += performance.now() - d0;
      // Keep a few frames in flight, not the whole video.
      while (run.encoder.encodeQueueSize > queue) {
        await new Promise<void>((r) => run.encoder.addEventListener("dequeue", () => r(), { once: true }));
      }
    }
  }
  await Promise.all(runs.map((r) => r.encoder.flush()));
  for (const run of runs) run.encoder.close();
  if (failed) throw failed;
  const description = runs[0]?.description ?? null;
  const same = (a: Uint8Array | null, b: Uint8Array | null) =>
    a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
  if (runs.some((r) => !same(r.description, description))) {
    throw new Error("reel: the parallel encoders wrote different stream headers; render with --segments 1 --pages 1");
  }
  for (const run of runs) run.flush();
  await Promise.all(sends);
  return {
    frames: o.segments.reduce((n, s) => n + s.to - s.from, 0),
    codec: config.codec,
    description,
    drawMs: Math.round(drawMs),
    encodeMs: Math.round(performance.now() - t0),
  };
}
