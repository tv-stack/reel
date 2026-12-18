// Writes the page's encoded chunks to a file as they arrive: an MP4 of H.264 video, or a WebM of
// VP9 video (with each frame's alpha picture as side data), and, when the composition has audio,
// one AAC or Opus track (Opus in a WebM). In a page (the studio's browser export) it writes to
// memory instead, and `finish` resolves the file's bytes.
import type { PageAudioReport, WireChunk } from "../browser/runtime.ts";

export interface Muxer {
  addVideo(chunks: WireChunk[]): Promise<void>;
  addAudio(chunks: WireChunk[]): Promise<void>;
  /** Closes the file; with no path, resolves its bytes. */
  finish(): Promise<ArrayBuffer | null>;
  /** Gives the file up unfinished and closes it. */
  cancel(): Promise<void>;
}

export interface MuxVideo {
  codec: string;
  width: number;
  height: number;
  fps: number;
  /** The avcC record, base64 (H.264 only). */
  description?: string;
  /** The container: MP4 (the default) or WebM. */
  container?: "mp4" | "webm";
  /** Frames carry alpha pictures (WebM). */
  alpha?: boolean;
}

/** Starts loading the muxer library; a render calls it early so it loads while the page starts. */
export const loadMuxer = (): Promise<typeof import("mediabunny")> => (mediabunny ??= import("mediabunny"));
let mediabunny: Promise<typeof import("mediabunny")> | undefined;

/** Bytes from base64, in Node and in a page. */
export function fromBase64(text: string): Uint8Array {
  const node = (globalThis as { Buffer?: { from(text: string, encoding: "base64"): Uint8Array } }).Buffer;
  if (node) return node.from(text, "base64");
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** A muxer writing the file at `path`, or, with null, one in memory. */
export async function createMuxer(path: string | null, video: MuxVideo, audio: PageAudioReport | null, load: () => Promise<typeof import("mediabunny")> = loadMuxer): Promise<Muxer> {
  const { BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, FilePathTarget, Mp4OutputFormat, Output, WebMOutputFormat } =
    await load();
  const webm = video.container === "webm";
  const target = path === null ? new BufferTarget() : new FilePathTarget(path);
  const output = new Output({
    // moov at the end: chunks go to the file as they come (in memory, it is moved to the front).
    format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: path === null ? "in-memory" : false }),
    target,
  });
  // No creation time: the same frames make the same file, byte for byte.
  output.setMetadataTags({ creationTime: null });
  const videoSource = new EncodedVideoPacketSource(webm ? "vp9" : "avc");
  output.addVideoTrack(videoSource, { frameRate: video.fps, ...(video.alpha ? { canBeTransparent: true } : {}) });
  const audioSource = audio ? new EncodedAudioPacketSource(audio.codec) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();
  const packet = (c: WireChunk) =>
    new EncodedPacket(
      fromBase64(c.data),
      c.key ? "key" : "delta",
      c.timestamp / 1e6,
      c.duration / 1e6,
      undefined,
      undefined,
      c.alpha ? { alpha: fromBase64(c.alpha) } : undefined,
    );
  let firstVideo = true;
  let firstAudio = true;
  return {
    async addVideo(chunks) {
      for (const c of chunks) {
        const meta = firstVideo
          ? {
              decoderConfig: {
                codec: video.codec,
                codedWidth: video.width,
                codedHeight: video.height,
                ...(video.description ? { description: fromBase64(video.description) } : {}),
              },
            }
          : undefined;
        firstVideo = false;
        await videoSource.add(packet(c), meta);
      }
    },
    async addAudio(chunks) {
      if (!audioSource || !audio) throw new Error("reel: audio chunks without an audio track");
      for (const c of chunks) {
        const meta = firstAudio
          ? {
              decoderConfig: {
                codec: audio.codecString,
                sampleRate: audio.sampleRate,
                numberOfChannels: audio.numberOfChannels,
                description: audio.description ? fromBase64(audio.description) : undefined,
              },
            }
          : undefined;
        firstAudio = false;
        await audioSource.add(packet(c), meta);
      }
    },
    async finish() {
      videoSource.close();
      audioSource?.close();
      await output.finalize();
      return target instanceof BufferTarget ? target.buffer : null;
    },
    cancel: () => output.cancel(),
  };
}
