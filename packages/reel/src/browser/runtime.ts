// The page side of a render: mounts the composition on a WebGL canvas, draws frames and encodes
// them with WebCodecs. Encoded chunks leave the page through `__reelEmit` (a Playwright binding);
// no frame is ever screenshotted.
import type { Composition } from "../core/composition.ts";
import { mountStage, type Stage } from "../draw/stage.ts";
import { avcCodec } from "../shared/codec.ts";

/** Encoder settings of a render. */
export interface EncodeOptions {
  /** `hardware` (VideoToolbox on macOS), `software`, or `auto` (the browser picks). */
  acceleration: "hardware" | "software" | "auto";
  /** Bits per second. */
  bitrate: number;
  /** A key frame every this many frames. */
  keyFrameInterval: number;
  /** First frame, and the frame after the last. */
  from: number;
  to: number;
  /** Encoders working at the same time, each on its own run of frames (at most one per key frame interval). */
  segments: number;
}

/** One encoded chunk, as it crosses to Node (data in base64). */
export interface WireChunk {
  /** The run of frames (and encoder) it belongs to; runs are written in order. */
  segment: number;
  data: string;
  key: boolean;
  timestamp: number;
  duration: number;
  /** The avcC record (base64), on the first chunk that has it. */
  description?: string;
}

/** What the render reports at the end. */
export interface RenderReport {
  frames: number;
  codec: string;
  description: string | null;
  width: number;
  height: number;
  hardware: boolean | null;
  /** Encoders that worked at the same time. */
  segments: number;
  drawMs: number;
  encodeMs: number;
}

declare global {
  interface Window {
    __reel?: ReelPage;
    __reelEmit?: (chunks: WireChunk[]) => Promise<void>;
  }
}

/** What the CLI calls in the page. */
export interface ReelPage {
  config: { width: number; height: number; fps: number; durationInFrames: number };
  still(frame: number): Promise<string>;
  render(options: EncodeOptions): Promise<RenderReport>;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  }
  return btoa(s);
}

export async function boot(composition: Composition<Stage>): Promise<void> {
  const canvas = document.createElement("canvas");
  document.body.style.margin = "0";
  document.body.append(canvas);
  const stage = await mountStage(composition, canvas);
  const { width, height, fps, durationInFrames } = composition;

  const page: ReelPage = {
    config: { width, height, fps, durationInFrames },

    async still(frame) {
      await stage.draw(frame);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"),
      );
      return toBase64(new Uint8Array(await blob.arrayBuffer()));
    },

    async render(o) {
      const codec = avcCodec(width, height, fps);
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        framerate: fps,
        bitrate: o.bitrate,
        bitrateMode: "variable",
        latencyMode: "quality",
        avc: { format: "avc" },
        hardwareAcceleration:
          o.acceleration === "hardware"
            ? "prefer-hardware"
            : o.acceleration === "software"
              ? "prefer-software"
              : "no-preference",
      };
      const support = await VideoEncoder.isConfigSupported(config);
      if (!support.supported) throw new Error(`reel: this browser cannot encode ${codec} (${o.acceleration})`);

      // The frames are cut into `segments` runs, each with its own encoder and starting on a key
      // frame. Frames are drawn in turn for each run, so the encoders work at the same time;
      // Node writes the runs to the file one after another.
      const total = o.to - o.from;
      const count = Math.max(1, Math.min(o.segments, Math.floor(total / o.keyFrameInterval) || 1));
      const size = Math.ceil(total / count);
      let failed: Error | null = null;
      const sends: Promise<void>[] = [];
      const runs = Array.from({ length: count }, (_, segment) => {
        const from = o.from + segment * size;
        const run = {
          from,
          to: Math.min(o.to, from + size),
          description: null as string | null,
          batch: [] as WireChunk[],
          flush() {
            if (run.batch.length) sends.push(window.__reelEmit!(run.batch));
            run.batch = [];
          },
          encoder: new VideoEncoder({
            output(chunk, meta) {
              let fresh: string | undefined;
              if (meta?.decoderConfig?.description && !run.description) {
                const d = meta.decoderConfig.description;
                fresh = run.description = toBase64(
                  ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d),
                );
              }
              const bytes = new Uint8Array(chunk.byteLength);
              chunk.copyTo(bytes);
              run.batch.push({
                segment,
                data: toBase64(bytes),
                key: chunk.type === "key",
                timestamp: chunk.timestamp,
                duration: chunk.duration ?? Math.round(1e6 / fps),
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
      const frameUs = 1e6 / fps;
      for (let i = 0; i < size; i++) {
        for (const run of runs) {
          const f = run.from + i;
          if (f >= run.to) continue;
          if (failed) throw failed;
          const d0 = performance.now();
          await stage.draw(f);
          const frame = new VideoFrame(canvas, {
            timestamp: Math.round((f - o.from) * frameUs),
            duration: Math.round(frameUs),
          });
          drawMs += performance.now() - d0;
          run.encoder.encode(frame, { keyFrame: i % o.keyFrameInterval === 0 });
          frame.close();
          // Keep a few frames in flight, not the whole video.
          while (run.encoder.encodeQueueSize > 4) {
            await new Promise<void>((r) => run.encoder.addEventListener("dequeue", () => r(), { once: true }));
          }
        }
      }
      await Promise.all(runs.map((r) => r.encoder.flush()));
      for (const run of runs) run.encoder.close();
      if (failed) throw failed;
      const description = runs[0]!.description;
      if (runs.some((r) => r.description !== description)) {
        throw new Error("reel: the parallel encoders wrote different stream headers; render with --segments 1");
      }
      for (const run of runs) run.flush();
      await Promise.all(sends);
      return {
        frames: o.to - o.from,
        codec,
        description,
        width,
        height,
        hardware: o.acceleration === "auto" ? null : o.acceleration === "hardware",
        segments: count,
        drawMs: Math.round(drawMs),
        encodeMs: Math.round(performance.now() - t0),
      };
    },
  };
  window.__reel = page;
}
