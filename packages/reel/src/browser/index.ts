// @js-stack/reel/browser: render a composition to an MP4 inside any web page (WebCodecs, and
// mediabunny to mux), or mount it on a canvas to preview frames. Nothing leaves the page.
import type { Composition, VideoContent } from "../core/composition.ts";
import { mountStage, type MountedStage, type Stage } from "../draw/stage.ts";
import { splitFrames } from "../shared/segments.ts";
import { encodeAudio, mixAudio } from "./audio.ts";
import { encodeVideo, type Acceleration } from "./encode.ts";

export type { Acceleration } from "./encode.ts";
export type { MountedStage } from "../draw/stage.ts";

/**
 * Mounts a composition on `canvas` (a new one if none) and runs its setup: `draw(frame)` then
 * shows any frame, for a preview.
 */
export async function mount(
  composition: Composition<Stage>,
  canvas: HTMLCanvasElement = document.createElement("canvas"),
): Promise<MountedStage & { canvas: HTMLCanvasElement }> {
  const stage = await mountStage(composition, canvas);
  return Object.assign(stage, { canvas });
}

export interface BrowserRenderOptions {
  /** Default `auto`. */
  acceleration?: Acceleration;
  /** Video bits per second. Default 8 Mbit/s. */
  bitrate?: number;
  /** Audio bits per second. Default 192 kbit/s. */
  audioBitrate?: number;
  /** What the encoder is tuned for. Default the composition's `content`, else `default`. */
  content?: VideoContent;
  /** Frames `from` to `to` (the frame after the last). Default the whole video. */
  from?: number;
  to?: number;
  /**
   * Encoders working at the same time on runs of frames. Default 1: encoders that share a page
   * do not give the same bits twice, so more than one is a little faster but not deterministic.
   */
  segments?: number;
  /** A canvas to draw on (default a new one, not in the document). */
  canvas?: HTMLCanvasElement;
  /** Called with the share of segment 0's frames encoded so far (0 to 1). */
  onProgress?: (progress: number) => void;
}

/** Renders a composition to an MP4 file in the page and resolves it as a Blob. */
export async function renderToBlob(composition: Composition<Stage>, o: BrowserRenderOptions = {}): Promise<Blob> {
  const { BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } =
    await import("mediabunny");
  const { width, height, fps, durationInFrames } = composition;
  const stage = await mount(composition, o.canvas);
  const from = o.from ?? 0;
  const to = Math.min(o.to ?? durationInFrames, durationInFrames);
  const keyFrameInterval = Math.round(fps * 2);
  const segments = splitFrames(from, to, o.segments ?? 1, keyFrameInterval);
  const held = segments.map(() => [] as { data: Uint8Array; key: boolean; timestamp: number; duration: number }[]);
  let done = 0;
  const video = await encodeVideo(
    stage,
    stage.canvas,
    {
      acceleration: o.acceleration ?? "auto",
      bitrate: o.bitrate ?? 8e6,
      keyFrameInterval,
      origin: from,
      segments,
      content: o.content ?? composition.content,
    },
    (frames) => {
      for (const f of frames) {
        held[f.segment]!.push(f);
        if (f.segment === 0) o.onProgress?.(++done / (segments[0]!.to - segments[0]!.from));
      }
    },
  );
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const videoSource = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(videoSource, { frameRate: fps });
  const mixed = await mixAudio(stage.audioTracks, fps, from, to);
  const audioPackets: { data: Uint8Array; key: boolean; timestamp: number; duration: number }[] = [];
  const audio = mixed ? await encodeAudio(mixed, o.audioBitrate ?? 192e3, (p) => void audioPackets.push(...p)) : null;
  const audioSource = audio ? new EncodedAudioPacketSource(audio.codec) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();
  let first = true;
  for (const run of held) {
    for (const f of run) {
      const packet = new EncodedPacket(f.data, f.key ? "key" : "delta", f.timestamp / 1e6, f.duration / 1e6);
      await videoSource.add(
        packet,
        first
          ? {
              decoderConfig: {
                codec: video.codec,
                codedWidth: width,
                codedHeight: height,
                description: video.description ?? undefined,
              },
            }
          : undefined,
      );
      first = false;
    }
  }
  if (audio && audioSource) {
    let firstAudio = true;
    for (const p of audioPackets) {
      await audioSource.add(
        new EncodedPacket(p.data, p.key ? "key" : "delta", p.timestamp / 1e6, p.duration / 1e6),
        firstAudio
          ? {
              decoderConfig: {
                codec: audio.codecString,
                sampleRate: audio.sampleRate,
                numberOfChannels: audio.numberOfChannels,
                description: audio.description ?? undefined,
              },
            }
          : undefined,
      );
      firstAudio = false;
    }
  }
  await output.finalize();
  return new Blob([target.buffer!], { type: "video/mp4" });
}
