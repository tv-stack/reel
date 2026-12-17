// Render formats: what an output path means (MP4, WebM, GIF, a PNG folder), quality presets, the GIF
// writer (decoded back here), the studio export's checks, and, with a Chrome, a transparent scene
// rendered to each format through the CLI.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome } from "../src/node/cdp.ts";
import { fastRequest, renderFormat } from "../src/node/client.js";
import { defaultOutput, formatOf, gifColors, gifFrames, imageQuality, parseQuality, parseScale, qualityBitrate, scaledSize, sequenceName } from "../src/node/formats.ts";
import { GifWriter, lzw, quantize } from "../src/node/gif.ts";
import { defaultExportOutput, resolveOutputPath, validateRequest, type RenderTarget } from "../src/node/studio/export.ts";
import { vp9Codec } from "../src/shared/codec.ts";
import { isTransparent } from "../src/shared/color.ts";

const bin = fileURLToPath(new URL("../bin/reel.js", import.meta.url));
const run = promisify(execFile);

function hasChrome(): boolean {
  try {
    findChrome();
    return true;
  } catch {
    return false;
  }
}

/** A small GIF reader: each frame's size, delay, transparency and palette indices (LZW decoded). */
function readGif(bytes: Uint8Array) {
  let p = 0;
  const u8 = () => bytes[p++]!;
  const u16 = () => {
    const v = bytes[p]! | (bytes[p + 1]! << 8);
    p += 2;
    return v;
  };
  const header = String.fromCharCode(...bytes.subarray(0, 6));
  p = 6;
  const width = u16();
  const height = u16();
  const flags = u8();
  p += 2;
  if (flags & 0x80) p += 3 << ((flags & 7) + 1);
  let loop: number | null = null;
  let delay = 0;
  let transparent = false;
  const frames: { delay: number; transparent: boolean; palette: Uint8Array; indices: Uint8Array }[] = [];
  const blocks = () => {
    const out: number[] = [];
    for (let n = u8(); n; n = u8()) {
      for (let i = 0; i < n; i++) out.push(u8());
    }
    return out;
  };
  while (p < bytes.length) {
    const b = u8();
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = u8();
      const data = blocks();
      if (label === 0xf9) {
        transparent = (data[0]! & 1) === 1;
        delay = data[1]! | (data[2]! << 8);
      } else if (label === 0xff && String.fromCharCode(...data.slice(0, 11)) === "NETSCAPE2.0") {
        loop = data[12]! | (data[13]! << 8);
      }
      continue;
    }
    if (b !== 0x2c) throw new Error(`bad block ${b}`);
    p += 8;
    const f = u8();
    const size = 3 << ((f & 7) + 1);
    const palette = bytes.slice(p, p + size);
    p += size;
    const minBits = u8();
    const indices = decodeLzw(Uint8Array.from(blocks()), minBits, width * height);
    frames.push({ delay, transparent, palette, indices });
  }
  return { header, width, height, loop, frames };
}

function decodeLzw(data: Uint8Array, minBits: number, count: number): Uint8Array {
  const clear = 1 << minBits;
  const end = clear + 1;
  let size = minBits + 1;
  let dict: number[][] = [];
  const reset = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => [i]);
    size = minBits + 1;
  };
  reset();
  const out: number[] = [];
  let bit = 0;
  let prev: number[] | null = null;
  while (out.length < count) {
    let code = 0;
    for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3]! >> (bit & 7)) & 1) << i;
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === end) break;
    const entry: number[] = code < dict.length ? dict[code]! : [...prev!, prev![0]!];
    out.push(...entry);
    if (prev && dict.length < 4096) dict.push([...prev, entry[0]!]);
    prev = entry;
    if (dict.length === 1 << size && size < 12) size++;
  }
  return Uint8Array.from(out);
}

describe("render formats", () => {
  it("reads the format from the output, and --format must agree", () => {
    expect(formatOf("out/a.mp4")).toBe("mp4");
    expect(formatOf("out/a.WEBM")).toBe("webm");
    expect(formatOf("out/a.gif")).toBe("gif");
    expect(formatOf("out/frames/")).toBe("png");
    expect(formatOf("out/frames")).toBe("png");
    expect(formatOf("out/frames", "png")).toBe("png");
    expect(() => formatOf("out/a.mov")).toThrow(/\.mp4, \.webm, \.gif/);
    expect(() => formatOf("out/a.png", "png")).toThrow(/folder/);
    expect(() => formatOf("out/a.mp4", "gif")).toThrow(/--format gif/);
    expect(() => formatOf("out/a.mp4", "avi")).toThrow(/--format is/);
    expect(defaultOutput("intro", "png")).toBe("out/intro-frames/");
    expect(defaultOutput("intro", "webm")).toBe("out/intro.webm");
  });

  it("the CLI client agrees, and checks the options of each format", () => {
    const dir = mkdtempSync(join(tmpdir(), "reel-client-"));
    const scene = join(dir, "scene.ts");
    writeFileSync(scene, "export default {};\n");
    expect(renderFormat(undefined, undefined)).toBe("mp4");
    expect(renderFormat(undefined, "gif")).toBe("gif");
    expect(renderFormat("x/a.webm", undefined)).toBe("webm");
    expect(renderFormat("x/frames/", undefined)).toBe("png");
    expect(() => renderFormat("x/a.png", undefined)).toThrow(/folder/);
    expect(() => renderFormat("x/a.mp4", "webm")).toThrow(/--format webm/);
    const gif = fastRequest("render", scene, { output: "out/a.gif", quality: "low", fps: "10", scale: "50%" }) as { video: Record<string, unknown> };
    expect(gif.video).toMatchObject({ format: "gif", quality: "low", fps: 10, scale: 0.5, bitrate: undefined });
    const mp4 = fastRequest("render", scene, {}) as { video: Record<string, unknown> };
    expect(mp4.video).toMatchObject({ format: "mp4", bitrate: 8e6 });
    expect((mp4.video.output as string).endsWith("out/scene.mp4")).toBe(true);
    const webm = fastRequest("render", scene, { format: "webm", "no-alpha": true }) as { video: Record<string, unknown> };
    expect(webm.video).toMatchObject({ format: "webm", alpha: false });
    const seq = fastRequest("render", scene, { format: "png" }) as { video: Record<string, unknown> };
    expect((seq.video.output as string).endsWith("out/scene-frames")).toBe(true);
    expect(() => fastRequest("render", scene, { output: "a.mp4", fps: "10" })).toThrow(/--fps is for a GIF/);
    expect(() => fastRequest("render", scene, { output: "a.mp4", alpha: true })).toThrow(/--alpha is for a WebM/);
    expect(() => fastRequest("render", scene, { output: "a.gif", quality: "best" })).toThrow(/--quality/);
    expect(() => fastRequest("render", scene, { output: "a.gif", scale: "2" })).toThrow(/--scale/);
    expect(fastRequest("still", scene, { output: "a.jpg", quality: "max" })).toMatchObject({ still: { quality: "max" } });
    rmSync(dir, { recursive: true, force: true });
  });

  it("quality presets: bitrates from the picture's size, GIF colors, image quality", () => {
    expect(qualityBitrate("high", 1920, 1080, 30)).toBe(8_090_000);
    expect(qualityBitrate("low", 1920, 1080, 30)).toBe(2_490_000);
    expect(qualityBitrate("max", 1920, 1080, 30)).toBeGreaterThan(qualityBitrate("high", 1920, 1080, 30));
    expect(qualityBitrate("low", 64, 64, 1)).toBe(200_000);
    expect([gifColors("low"), gifColors("medium"), gifColors("high"), gifColors("max")]).toEqual([32, 64, 128, 256]);
    expect(imageQuality(undefined, 0.92)).toBe(0.92);
    expect(imageQuality("low", 0.92)).toBe(0.6);
    expect(parseQuality(undefined)).toBeUndefined();
    expect(() => parseQuality("ultra")).toThrow(/low, medium, high or max/);
    expect(parseScale("25%")).toBe(0.25);
    expect(parseScale(0.5)).toBe(0.5);
    expect(() => parseScale(1.5)).toThrow(/0.05 to 1/);
    expect(scaledSize(1920, 1080, 0.5)).toEqual({ width: 960, height: 540 });
    expect(scaledSize(641, 361, 0.33)).toEqual({ width: 212, height: 120 });
    expect(vp9Codec(640, 360, 30)).toBe("vp09.00.31.08");
    expect(vp9Codec(1920, 1080, 30)).toBe("vp09.00.41.08");
    expect(vp9Codec(3840, 2160, 30)).toBe("vp09.00.51.08");
    expect(isTransparent(undefined)).toBe(false);
    expect(isTransparent("#101820")).toBe(false);
    expect(isTransparent("#00000000")).toBe(true);
    expect(isTransparent("transparent")).toBe(true);
    expect(isTransparent(0x000000ff)).toBe(false);
  });

  it("GIF frames follow the video's clock and add up to its length", () => {
    const { frames, delays } = gifFrames(0, 60, 30, 15);
    expect(frames).toHaveLength(30);
    expect(frames.slice(0, 4)).toEqual([0, 2, 4, 6]);
    expect(delays.reduce((a, b) => a + b, 0)).toBe(200);
    const all = gifFrames(10, 20, 30, 60);
    expect(all.frames).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect(all.delays.every((d) => d >= 2)).toBe(true);
    expect(sequenceName(42, 300)).toBe("frame-00042.png");
    expect(sequenceName(7, 1_234_567)).toBe("frame-0000007.png");
  });

  it("the GIF writer's frames decode back to the same picture", () => {
    const dir = mkdtempSync(join(tmpdir(), "reel-gif-"));
    try {
      const w = 37;
      const h = 21;
      const frame = (shift: number) => {
        const rgba = new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const p = (y * w + x) * 4;
            const band = Math.floor(((x + shift) % w) / 8);
            rgba.set([band * 60, 255 - band * 50, (y * 12) % 256, x < 3 ? 0 : 255], p);
          }
        return rgba;
      };
      const file = join(dir, "a.gif");
      // Fewer colors than the palette holds: each comes back within its 5-bit bucket.
      const gif = new GifWriter(file, { width: w, height: h, colors: 256 });
      gif.addFrame(frame(0), 7);
      gif.addFrame(frame(9), 5);
      gif.finish();
      const read = readGif(readFileSync(file));
      expect(read).toMatchObject({ header: "GIF89a", width: w, height: h, loop: 0 });
      expect(read.frames.map((f) => [f.delay, f.transparent])).toEqual([
        [7, true],
        [5, true],
      ]);
      const source = frame(9);
      const { indices, palette } = read.frames[1]!;
      for (let i = 0; i < w * h; i++) {
        if (source[i * 4 + 3]! < 128) {
          expect(indices[i]).toBe(0);
          continue;
        }
        // Each channel within the 5-bit bucket's rounding.
        for (let c = 0; c < 3; c++) expect(Math.abs(palette[indices[i]! * 3 + c]! - source[i * 4 + c]!)).toBeLessThanOrEqual(8);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("LZW round-trips long runs past the 4096-code table, and quantize keeps to its colors", () => {
    const n = 200_000;
    const indices = new Uint8Array(n);
    for (let i = 0; i < n; i++) indices[i] = (i * 7 + (i >> 5)) & 255;
    const bytes: number[] = [];
    lzw(indices, 8, { byte: (b) => bytes.push(b), bytes: (b) => bytes.push(...Array.from(b)) });
    const data: number[] = [];
    let p = 1;
    for (let len = bytes[p++]!; len; len = bytes[p++]!) {
      data.push(...bytes.slice(p, p + len));
      p += len;
    }
    expect(Array.from(decodeLzw(Uint8Array.from(data), 8, n))).toEqual(Array.from(indices));
    const rgba = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) rgba.set([i & 255, (i >> 4) & 255, (i * 3) & 255, 255], i * 4);
    const q = quantize(rgba, 64, 64, 16);
    expect(q.transparent).toBe(false);
    expect(q.palette.length).toBeLessThanOrEqual(16 * 3);
    expect(Math.max(...q.indices)).toBeLessThan(16);
  });

  it("the studio export checks each kind's output and options", () => {
    const root = mkdtempSync(join(tmpdir(), "reel-export-"));
    try {
      const target: RenderTarget = { id: "0", entry: join(root, "intro.ts"), name: "intro.ts", publicDir: null, projectRoot: root };
      expect(defaultExportOutput("intro", "webm")).toBe(join("out", "intro.webm"));
      expect(defaultExportOutput("intro", "sequence")).toBe(join("out", "intro-frames"));
      expect(resolveOutputPath(target, "gif", undefined, 0)).toBe(join(root, "out", "intro.gif"));
      expect(resolveOutputPath(target, "sequence", "out/frames/", 0)).toBe(join(root, "out", "frames"));
      expect(resolveOutputPath(target, "webm", "out/x.webm", 0)).toBe(join(root, "out", "x.webm"));
      expect(() => resolveOutputPath(target, "webm", "out/x.mp4", 0)).toThrow(/\.webm/);
      expect(() => resolveOutputPath(target, "gif", "out/x.webm", 0)).toThrow(/\.gif/);
      expect(() => resolveOutputPath(target, "sequence", "out/x.png", 0)).toThrow(/folder/);
      expect(() => resolveOutputPath(target, "gif", "../x.gif", 0)).toThrow();
      expect(validateRequest("gif", { quality: "low", scale: 0.5, fps: 12 })).toEqual({ quality: "low", scale: 0.5, fps: 12 });
      expect(validateRequest("video", { scale: 0.5, fps: 12 })).toEqual({ quality: undefined, scale: undefined, fps: undefined });
      expect(() => validateRequest("gif", { fps: 0 })).toThrow(/fps/);
      expect(() => validateRequest("gif", { scale: 3 })).toThrow(/scale/);
      expect(() => validateRequest("webm", { quality: "best" as never })).toThrow(/quality/);
      expect(() => validateRequest("webm", { acceleration: "hardware" })).toThrow(/software/);
      expect(() => validateRequest("webm", { alpha: "yes" as never })).toThrow(/alpha/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!hasChrome())("render formats in headless Chromium", () => {
  let dir = "";
  const reel = async (...args: string[]) => (await run(process.execPath, [bin, ...args], { cwd: dir })).stdout;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "reel-formats-"));
    writeFileSync(
      join(dir, "scene.ts"),
      `import { defineComposition, interpolate } from "@js-stack/reel";
export default defineComposition({
  width: 320, height: 180, fps: 30, durationInFrames: 30, background: "#00000000",
  setup(stage) {
    const box = stage.node({ x: 20, y: 60, w: 80, h: 60, color: "#ff3366" });
    return (frame) => { box.x = interpolate(frame, [0, 29], [20, 220]); };
  },
});
`,
    );
  });
  afterAll(async () => {
    await reel("stop").catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes a WebM with an alpha picture on every frame, a transparent GIF, and RGBA PNG frames", async () => {
    const webm = JSON.parse(await reel("render", "scene.ts", "-o", "out/a.webm", "--json", "--no-daemon")) as { report: { format: string; alpha: boolean; codec: string } };
    expect(webm.report).toMatchObject({ format: "webm", alpha: true, codec: "vp09.00.31.08" });
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(join(dir, "out/a.webm")) });
    const track = (await input.getPrimaryVideoTrack())!;
    expect(track.codec).toBe("vp9");
    let packets = 0;
    let alpha = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      packets++;
      if (packet.sideData?.alpha?.length) alpha++;
    }
    input.dispose?.();
    expect([packets, alpha]).toEqual([30, 30]);

    const opaque = JSON.parse(await reel("render", "scene.ts", "-o", "out/b.webm", "--no-alpha", "--json", "--no-daemon")) as { report: { alpha: boolean } };
    expect(opaque.report.alpha).toBe(false);

    await reel("render", "scene.ts", "-o", "out/a.gif", "--fps", "10", "--quality", "low", "--no-daemon");
    const gif = readGif(readFileSync(join(dir, "out/a.gif")));
    expect([gif.width, gif.height, gif.frames.length]).toEqual([320, 180, 10]);
    expect(gif.frames[0]!.transparent).toBe(true);
    expect(gif.frames[0]!.palette.length).toBeLessThanOrEqual(32 * 3);

    mkdirSync(join(dir, "out/frames"), { recursive: true });
    writeFileSync(join(dir, "out/frames/frame-99999.png"), "old");
    writeFileSync(join(dir, "out/frames/notes.txt"), "kept");
    await reel("render", "scene.ts", "-o", "out/frames/", "--scale", "0.5", "--frames", "0:12", "--no-daemon");
    const files = readdirSync(join(dir, "out/frames")).sort();
    expect(files).toEqual([...Array.from({ length: 12 }, (_, i) => `frame-${String(i).padStart(5, "0")}.png`), "notes.txt"]);
    const png = readFileSync(join(dir, "out/frames/frame-00006.png"));
    // 160 × 180/2, color type 6 (RGBA).
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([160, 90, 6]);
    expect(existsSync(join(dir, "out/frames/frame-99999.png"))).toBe(false);
  }, 120_000);
});
