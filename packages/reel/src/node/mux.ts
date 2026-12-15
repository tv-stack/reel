// Writes the page's encoded chunks to an MP4 file as they arrive: H.264 video and, when the
// composition has audio, one AAC (or Opus) track.
import type { PageAudioReport, WireChunk } from "../browser/runtime.ts";

export interface Muxer {
  addVideo(chunks: WireChunk[]): Promise<void>;
  addAudio(chunks: WireChunk[]): Promise<void>;
  finish(): Promise<void>;
  /** Gives the file up unfinished and closes it. */
  cancel(): Promise<void>;
}

export interface MuxVideo {
  codec: string;
  width: number;
  height: number;
  fps: number;
  /** The avcC record, base64. */
  description: string;
}

/** Starts loading the muxer library; a render calls it early so it loads while the page starts. */
export const loadMuxer = (): Promise<typeof import("mediabunny")> => (mediabunny ??= import("mediabunny"));
let mediabunny: Promise<typeof import("mediabunny")> | undefined;

export async function createMuxer(path: string, video: MuxVideo, audio: PageAudioReport | null): Promise<Muxer> {
  const { EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, FilePathTarget, Mp4OutputFormat, Output } =
    await loadMuxer();
  const output = new Output({
    // moov at the end: chunks go to the file as they come.
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new FilePathTarget(path),
  });
  // No creation time: the same frames make the same file, byte for byte.
  output.setMetadataTags({ creationTime: null });
  const videoSource = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(videoSource, { frameRate: video.fps });
  const audioSource = audio ? new EncodedAudioPacketSource(audio.codec) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();
  const packet = (c: WireChunk) =>
    new EncodedPacket(Buffer.from(c.data, "base64"), c.key ? "key" : "delta", c.timestamp / 1e6, c.duration / 1e6);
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
                description: Buffer.from(video.description, "base64"),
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
                description: audio.description ? Buffer.from(audio.description, "base64") : undefined,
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
    },
    cancel: () => output.cancel(),
  };
}
