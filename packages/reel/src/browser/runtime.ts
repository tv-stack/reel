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
}

/** One encoded chunk, as it crosses to Node (data in base64). */
export interface WireChunk {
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

      let description: string | null = null;
      let failed: Error | null = null;
      let batch: WireChunk[] = [];
      const sends: Promise<void>[] = [];
      const flushBatch = () => {
        if (batch.length) sends.push(window.__reelEmit!(batch));
        batch = [];
      };
      const encoder = new VideoEncoder({
        output(chunk, meta) {
          let fresh: string | undefined;
          if (meta?.decoderConfig?.description && !description) {
            const d = meta.decoderConfig.description;
            fresh = description = toBase64(
              ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d),
            );
          }
          const bytes = new Uint8Array(chunk.byteLength);
          chunk.copyTo(bytes);
          batch.push({
            data: toBase64(bytes),
            key: chunk.type === "key",
            timestamp: chunk.timestamp,
            duration: chunk.duration ?? Math.round(1e6 / fps),
            description: fresh,
          });
          if (batch.length >= 15) flushBatch();
        },
        error(e) {
          failed = e instanceof Error ? e : new Error(String(e));
        },
      });
      encoder.configure(config);

      let drawMs = 0;
      const t0 = performance.now();
      const frameUs = 1e6 / fps;
      for (let f = o.from; f < o.to; f++) {
        if (failed) throw failed;
        const d0 = performance.now();
        await stage.draw(f);
        const frame = new VideoFrame(canvas, {
          timestamp: Math.round((f - o.from) * frameUs),
          duration: Math.round(frameUs),
        });
        drawMs += performance.now() - d0;
        encoder.encode(frame, { keyFrame: (f - o.from) % o.keyFrameInterval === 0 });
        frame.close();
        // Keep a few frames in flight, not the whole video.
        while (encoder.encodeQueueSize > 4) {
          await new Promise<void>((r) => encoder.addEventListener("dequeue", () => r(), { once: true }));
        }
      }
      await encoder.flush();
      encoder.close();
      if (failed) throw failed;
      flushBatch();
      await Promise.all(sends);
      return {
        frames: o.to - o.from,
        codec,
        description,
        width,
        height,
        hardware: o.acceleration === "auto" ? null : o.acceleration === "hardware",
        drawMs: Math.round(drawMs),
        encodeMs: Math.round(performance.now() - t0),
      };
    },
  };
  window.__reel = page;
}
