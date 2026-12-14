// The page side of the CLI: mounts the composition on a WebGL canvas, draws stills and encodes
// frames with WebCodecs. Encoded chunks leave the page through `__reelEmit` (a Playwright
// binding); no frame is ever screenshotted.
import type { Composition } from "../core/composition.ts";
import { mountStage, type Stage } from "../draw/stage.ts";
import { encodeAudio, mixAudio } from "./audio.ts";
import { encodeVideo, type VideoEncodeOptions } from "./encode.ts";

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
}

/** What a video render of a page reports. */
export interface PageVideoReport {
  frames: number;
  codec: string;
  /** The avcC record, base64. */
  description: string | null;
  drawMs: number;
  encodeMs: number;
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

declare global {
  interface Window {
    __reel?: ReelPage;
    __reelError?: string;
    __reelEmit?: (chunks: WireChunk[]) => Promise<void>;
  }
}

/** What the CLI calls in the page. */
export interface ReelPage {
  config: { width: number; height: number; fps: number; durationInFrames: number; audio: number };
  /** Milliseconds from navigation to the module's start, of setup, and of loading the images. */
  timings: { boot: number; setup: number; load: number };
  /** Draws `frame`, POSTs it as an image file of `type` to `upload` (a URL), and returns the warnings. */
  still(frame: number, type: string, quality: number, upload: string): Promise<{ warnings: string[] }>;
  render(options: VideoEncodeOptions): Promise<PageVideoReport>;
  /** Mixes and encodes the soundtrack of frames `from` to `to`; null when there is none. */
  audio(from: number, to: number, bitrate: number): Promise<PageAudioReport | null>;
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
    config: { width, height, fps, durationInFrames, audio: composition.audio?.length ?? 0 },
    timings: { boot: Math.round(booted), ...stage.timings },

    async still(frame, type, quality, upload) {
      await stage.draw(frame);
      const body = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), type, quality),
      );
      // Binary over HTTP to the CLI's server: no base64, no DevTools message.
      const res = await fetch(upload, { method: "POST", body });
      if (!res.ok) throw new Error(`reel: the still upload failed (${res.status})`);
      return { warnings: stage.takeWarnings() };
    },

    async render(o) {
      const r = await encodeVideo(stage, canvas, o, (frames) =>
        emit(
          frames.map((f) => ({
            ...f,
            data: toBase64(f.data),
            description: f.description && toBase64(f.description),
          })),
        ),
      );
      return {
        frames: r.frames,
        codec: r.codec,
        description: r.description && toBase64(r.description),
        drawMs: r.drawMs,
        encodeMs: r.encodeMs,
        warnings: stage.takeWarnings(),
      };
    },

    async audio(from, to, bitrate) {
      const mixed = await mixAudio(composition.audio ?? [], fps, from, to);
      if (!mixed) return null;
      const r = await encodeAudio(mixed, bitrate, (packets) =>
        emit(packets.map((p) => ({ ...p, segment: -1, data: toBase64(p.data) }))),
      );
      return { ...r, description: r.description && toBase64(r.description) };
    },
  };
}
