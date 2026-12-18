// The muxer and the GIF writer without a file: the studio's browser export keeps both in memory.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import { describe, expect, it } from "vitest";
import { GifWriter } from "../src/node/gif.ts";
import { createMuxer, fromBase64 } from "../src/node/mux.ts";

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));

describe("in-memory output", () => {
  it("fromBase64 reads the same bytes with and without Buffer", () => {
    const text = b64([0, 1, 2, 250, 255]);
    expect([...fromBase64(text)]).toEqual([0, 1, 2, 250, 255]);
    const saved = (globalThis as { Buffer?: unknown }).Buffer;
    try {
      (globalThis as { Buffer?: unknown }).Buffer = undefined;
      expect([...fromBase64(text)]).toEqual([0, 1, 2, 250, 255]);
    } finally {
      (globalThis as { Buffer?: unknown }).Buffer = saved;
    }
  });

  it("a muxer with no path resolves a WebM whose packets read back in order", async () => {
    const muxer = await createMuxer(null, { codec: "vp09.00.10.08", width: 64, height: 36, fps: 30, container: "webm" }, null);
    const frames = [0, 1, 2].map((i) => ({ segment: 0, data: b64([0x82, 0x49, 0x83, 0x42, 0x00, i]), key: i === 0, timestamp: (i * 1e6) / 30, duration: 1e6 / 30 }));
    await muxer.addVideo(frames);
    const bytes = await muxer.finish();
    expect(bytes).toBeInstanceOf(ArrayBuffer);
    const input = new Input({ source: new BufferSource(bytes!), formats: ALL_FORMATS });
    const track = (await input.getPrimaryVideoTrack())!;
    expect(track.codec).toBe("vp9");
    const sink = new EncodedPacketSink(track);
    const read: number[] = [];
    for await (const p of sink.packets()) read.push(p.data.at(-1)!);
    expect(read).toEqual([0, 1, 2]);
  });

  it("the GIF writer gives a sink the same bytes it writes to a file", () => {
    const dir = mkdtempSync(join(tmpdir(), "reel-gif-sink-"));
    try {
      const rgba = new Uint8Array(8 * 4 * 4).map((_, i) => (i * 37) % 256);
      const draw = (gif: GifWriter) => {
        gif.addFrame(rgba, 4);
        gif.addFrame(rgba.map((v) => 255 - v), 4);
        gif.finish();
      };
      draw(new GifWriter(join(dir, "a.gif"), { width: 8, height: 4, colors: 64 }));
      const parts: Uint8Array[] = [];
      let closed = false;
      draw(new GifWriter({ write: (b) => void parts.push(b.slice()), close: () => void (closed = true) }, { width: 8, height: 4, colors: 64 }));
      expect(closed).toBe(true);
      expect(Buffer.concat(parts)).toEqual(readFileSync(join(dir, "a.gif")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
