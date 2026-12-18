// An animated GIF writer: each frame gets its own palette (median cut over a 15-bit histogram), its
// pixels the nearest of those colors, and LZW-compressed codes, written to the file as it comes. A
// pixel under half opaque becomes the transparent color. Plain code with no dependency, and the
// same frames always give the same bytes. It writes to a file in Node, or to any `GifSink` (the
// studio's browser export keeps the bytes in memory), so the file system is only touched for a path.
import { closeSync, openSync, writeSync } from "node:fs";

/** Where a GIF's bytes go, in order: `close` after the last. */
export interface GifSink {
  write(bytes: Uint8Array): void;
  close(): void;
}

/** A sink that writes a file. */
function fileSink(path: string): GifSink {
  const fd = openSync(path, "w");
  return { write: (bytes) => void writeSync(fd, bytes), close: () => closeSync(fd) };
}

export interface GifWriterOptions {
  width: number;
  height: number;
  /** Colors in each frame's palette, 2 to 256 (with the transparent one). Default 256. */
  colors?: number;
  /** Times the animation plays: 0 (the default) loops for ever. */
  loop?: number;
}

/** Writes a GIF to `target` (a path or a sink) frame by frame; `finish` closes it, `cancel` gives it up. */
export class GifWriter {
  readonly width: number;
  readonly height: number;
  private readonly colors: number;
  private sink: GifSink | null;
  frames = 0;

  constructor(target: string | GifSink, o: GifWriterOptions) {
    this.width = o.width;
    this.height = o.height;
    this.colors = Math.max(2, Math.min(256, Math.round(o.colors ?? 256)));
    this.sink = typeof target === "string" ? fileSink(target) : target;
    const head = new ByteWriter();
    head.text("GIF89a");
    head.u16(o.width);
    head.u16(o.height);
    // No global palette: every frame brings its own.
    head.bytes([0x00, 0x00, 0x00]);
    // NETSCAPE2.0: the loop count.
    head.bytes([0x21, 0xff, 0x0b]);
    head.text("NETSCAPE2.0");
    head.bytes([0x03, 0x01]);
    head.u16(Math.max(0, Math.round(o.loop ?? 0)));
    head.bytes([0x00]);
    this.write(head.done());
  }

  /** Adds a frame of RGBA pixels (`width × height × 4` bytes, not premultiplied) shown for `delay` hundredths of a second. */
  addFrame(rgba: Uint8Array, delay: number): void {
    if (rgba.length < this.width * this.height * 4) throw new Error(`gif: a frame needs ${this.width * this.height * 4} bytes (got ${rgba.length})`);
    const { palette, indices, transparent } = quantize(rgba, this.width, this.height, this.colors);
    const out = new ByteWriter();
    // Graphic control: the delay, the transparent index, and (with transparency) clear before the next frame.
    out.bytes([0x21, 0xf9, 0x04, ((transparent ? 2 : 1) << 2) | (transparent ? 1 : 0)]);
    out.u16(Math.max(0, Math.round(delay)));
    out.bytes([transparent ? 0 : 0, 0x00]);
    // Image descriptor with a local palette of 2^(bits) entries.
    const bits = Math.max(1, Math.ceil(Math.log2(Math.max(2, palette.length / 3))));
    out.bytes([0x2c]);
    out.u16(0);
    out.u16(0);
    out.u16(this.width);
    out.u16(this.height);
    out.bytes([0x80 | (bits - 1)]);
    const table = new Uint8Array(3 << bits);
    table.set(palette);
    out.bytes(table);
    lzw(indices, Math.max(2, bits), out);
    this.write(out.done());
    this.frames++;
  }

  finish(): void {
    if (this.sink === null) return;
    this.write(new Uint8Array([0x3b]));
    this.sink.close();
    this.sink = null;
  }

  cancel(): void {
    if (this.sink === null) return;
    this.sink.close();
    this.sink = null;
  }

  private write(bytes: Uint8Array): void {
    if (this.sink === null) throw new Error("gif: the file is closed");
    this.sink.write(bytes);
  }
}

/** A growing byte buffer. */
class ByteWriter {
  private buf = new Uint8Array(4096);
  length = 0;
  private room(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  byte(b: number) {
    this.room(1);
    this.buf[this.length++] = b;
  }
  bytes(list: ArrayLike<number>) {
    this.room(list.length);
    this.buf.set(list, this.length);
    this.length += list.length;
  }
  u16(v: number) {
    this.byte(v & 0xff);
    this.byte((v >> 8) & 0xff);
  }
  text(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  done(): Uint8Array {
    return this.buf.subarray(0, this.length);
  }
}

/**
 * A frame's palette (RGB triplets) and each pixel's index in it. Colors are counted on 5 bits per
 * channel, the boxes of colors split at the median of the channel they spread most along, and each
 * box's color is the mean of its pixels. With any pixel under half opaque, index 0 is transparent.
 */
export function quantize(rgba: Uint8Array, width: number, height: number, colors: number): { palette: Uint8Array; indices: Uint8Array; transparent: boolean } {
  const n = width * height;
  const counts = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  let transparent = false;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (rgba[p + 3]! < 128) {
      transparent = true;
      continue;
    }
    const r = rgba[p]!;
    const g = rgba[p + 1]!;
    const b = rgba[p + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    counts[key]!++;
    sums[key * 3] += r;
    sums[key * 3 + 1] += g;
    sums[key * 3 + 2] += b;
  }
  const keys: number[] = [];
  for (let k = 0; k < 32768; k++) if (counts[k]) keys.push(k);
  const room = Math.max(1, colors - (transparent ? 1 : 0));
  const boxes = medianCut(keys, counts, room);
  const offset = transparent ? 1 : 0;
  const palette = new Uint8Array((boxes.length + offset) * 3);
  // Each 15-bit color's index: its box's.
  const lookup = new Int16Array(32768).fill(-1);
  boxes.forEach((box, i) => {
    let total = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (const k of box) {
      total += counts[k]!;
      r += sums[k * 3]!;
      g += sums[k * 3 + 1]!;
      b += sums[k * 3 + 2]!;
      lookup[k] = i + offset;
    }
    const at = (i + offset) * 3;
    palette[at] = Math.round(r / total);
    palette[at + 1] = Math.round(g / total);
    palette[at + 2] = Math.round(b / total);
  });
  const indices = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (rgba[p + 3]! < 128) {
      indices[i] = 0;
      continue;
    }
    indices[i] = lookup[((rgba[p]! >> 3) << 10) | ((rgba[p + 1]! >> 3) << 5) | (rgba[p + 2]! >> 3)]!;
  }
  if (!boxes.length) return { palette: new Uint8Array(6), indices, transparent };
  return { palette, indices, transparent };
}

const channel = (k: number, c: number) => (c === 0 ? k >> 10 : c === 1 ? (k >> 5) & 31 : k & 31);

/** Splits the colors into at most `max` boxes; each box is a list of 15-bit colors. */
function medianCut(keys: number[], counts: Uint32Array, max: number): number[][] {
  if (!keys.length) return [];
  const boxes: number[][] = [keys];
  while (boxes.length < max) {
    // The box to split: the widest spread, weighted by how many pixels it holds.
    let pick = -1;
    let best = 0;
    let axis = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]!;
      if (box.length < 2) continue;
      let pixels = 0;
      const lo = [31, 31, 31];
      const hi = [0, 0, 0];
      for (const k of box) {
        pixels += counts[k]!;
        for (let c = 0; c < 3; c++) {
          const v = channel(k, c);
          if (v < lo[c]!) lo[c] = v;
          if (v > hi[c]!) hi[c] = v;
        }
      }
      const spans = [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!];
      const wide = spans[0]! >= spans[1]! && spans[0]! >= spans[2]! ? 0 : spans[1]! >= spans[2]! ? 1 : 2;
      const score = (spans[wide]! + 1) * Math.sqrt(pixels);
      if (score > best) {
        best = score;
        pick = i;
        axis = wide;
      }
    }
    if (pick < 0) break;
    const box = boxes[pick]!.sort((a, b) => channel(a, axis) - channel(b, axis) || a - b);
    let total = 0;
    for (const k of box) total += counts[k]!;
    let seen = 0;
    let cut = 1;
    for (let i = 0; i < box.length - 1; i++) {
      seen += counts[box[i]!]!;
      cut = i + 1;
      if (seen * 2 >= total) break;
    }
    boxes.splice(pick, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes;
}

/** GIF's LZW: variable-length codes from `minBits + 1` to 12 bits, in sub-blocks of up to 255 bytes. */
export function lzw(indices: Uint8Array, minBits: number, out: { byte(b: number): void; bytes(b: ArrayLike<number>): void }): void {
  out.byte(minBits);
  const clear = 1 << minBits;
  const end = clear + 1;
  let size = minBits + 1;
  let next = end + 1;
  let dict = new Map<number, number>();
  const block: number[] = [];
  let acc = 0;
  let accBits = 0;
  const emit = (code: number) => {
    acc |= code << accBits;
    accBits += size;
    while (accBits >= 8) {
      block.push(acc & 0xff);
      acc >>>= 8;
      accBits -= 8;
      if (block.length === 255) {
        out.byte(255);
        out.bytes(block);
        block.length = 0;
      }
    }
  };
  emit(clear);
  if (!indices.length) {
    emit(end);
  } else {
    let prefix = indices[0]!;
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i]!;
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (next < 4096) {
        dict.set(key, next++);
        // The decoder widens its codes one code later than the encoder adds: widen when `next` passes the size.
        if (next > 1 << size && size < 12) size++;
      } else {
        emit(clear);
        dict = new Map();
        size = minBits + 1;
        next = end + 1;
      }
      prefix = k;
    }
    emit(prefix);
    emit(end);
  }
  if (accBits > 0) block.push(acc & 0xff);
  if (block.length) {
    out.byte(block.length);
    out.bytes(block);
  }
  out.byte(0);
}
