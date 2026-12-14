// Writes the page's encoded H.264 chunks to an MP4 file as they arrive.
import type { WireChunk } from "../browser/runtime.ts";

export interface Muxer {
  add(chunks: WireChunk[]): Promise<void>;
  finish(): Promise<void>;
}

export interface MuxTrack {
  codec: string;
  width: number;
  height: number;
  fps: number;
}

/** Starts loading the muxer library; a render calls it early so it loads while the page starts. */
export const loadMuxer = (): Promise<typeof import("mediabunny")> => (mediabunny ??= import("mediabunny"));
let mediabunny: Promise<typeof import("mediabunny")> | undefined;

export async function createMuxer(path: string, track: MuxTrack): Promise<Muxer> {
  const { EncodedPacket, EncodedVideoPacketSource, FilePathTarget, Mp4OutputFormat, Output } = await loadMuxer();
  const output = new Output({
    // moov at the end: chunks go to the file as they come, nothing is held in memory.
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new FilePathTarget(path),
  });
  const source = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(source, { frameRate: track.fps });
  await output.start();
  let first = true;
  return {
    async add(chunks) {
      for (const c of chunks) {
        if (first && !c.description) throw new Error("reel: the first chunk has no avcC record");
        const packet = new EncodedPacket(
          Buffer.from(c.data, "base64"),
          c.key ? "key" : "delta",
          c.timestamp / 1e6,
          c.duration / 1e6,
        );
        const meta = first
          ? {
              decoderConfig: {
                codec: track.codec,
                codedWidth: track.width,
                codedHeight: track.height,
                description: Buffer.from(c.description!, "base64"),
              },
            }
          : undefined;
        await source.add(packet, meta);
        first = false;
      }
    },
    async finish() {
      source.close();
      await output.finalize();
    },
  };
}
