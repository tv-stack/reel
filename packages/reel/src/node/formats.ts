// What a render writes, read from its output path or asked for by name, and what a quality preset
// means for each kind of file: bits per second for MP4 and WebM, colors for a GIF, the encoder's
// quality for a JPEG or WebP still. Plain functions, so the CLI, the daemon and the studio's export
// agree, and the tests can check them without a browser.
import { extname } from "node:path";
import { ReelError } from "./errors.js";

/** The files `reel render` writes: H.264 MP4, VP9 WebM (with alpha when the picture has it), an animated GIF, numbered PNGs. */
export type RenderFormat = "mp4" | "webm" | "gif" | "png";
export const RENDER_FORMATS: readonly RenderFormat[] = ["mp4", "webm", "gif", "png"];

/** A quality preset: smaller files first. */
export type Quality = "low" | "medium" | "high" | "max";
export const QUALITIES: readonly Quality[] = ["low", "medium", "high", "max"];

/** Bits per pixel per frame of each preset (1920×1080 at 30 fps: 2.5, 5, 8 and 16 Mbit/s). */
const BITS_PER_PIXEL: Record<Quality, number> = { low: 0.04, medium: 0.08, high: 0.13, max: 0.26 };
/** Colors of a GIF's palettes by preset. */
const GIF_COLORS: Record<Quality, number> = { low: 32, medium: 64, high: 128, max: 256 };
/** A JPEG or WebP still's encoder quality by preset (PNG is lossless and ignores it). */
const IMAGE_QUALITY: Record<Quality, number> = { low: 0.6, medium: 0.8, high: 0.92, max: 1 };

export function parseQuality(value: unknown, what = "quality"): Quality | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "string" && (QUALITIES as readonly string[]).includes(value)) return value as Quality;
  throw new ReelError("usage", `${what} is low, medium, high or max (got ${JSON.stringify(value)})`);
}

/** The format of a render to `output`: `format` when given (it must match a file's ending), else the ending; a folder (no ending, or a trailing slash) is a PNG sequence. */
export function formatOf(output: string, format?: string): RenderFormat {
  if (format !== undefined && !(RENDER_FORMATS as readonly string[]).includes(format)) {
    throw new ReelError("usage", `--format is mp4, webm, gif or png (got ${format})`);
  }
  const folder = /[\\/]$/.test(output) || extname(output) === "";
  const ext = folder ? "" : extname(output).slice(1).toLowerCase();
  const byName: RenderFormat | null = folder ? "png" : ext === "mp4" || ext === "webm" || ext === "gif" ? ext : null;
  if (format === undefined) {
    if (!byName) throw new ReelError("output-invalid", `a render writes .mp4, .webm, .gif, or a folder of PNG frames (got ${output})`);
    return byName;
  }
  if (format === "png" ? !folder : byName !== format) {
    throw new ReelError("output-invalid", format === "png" ? `a PNG sequence is written into a folder: give -o a folder (got ${output})` : `--format ${format} writes a .${format} file (got ${output})`);
  }
  return format as RenderFormat;
}

/** The default output of a render of `name` in `format`, relative to the current folder. */
export function defaultOutput(name: string, format: RenderFormat): string {
  return format === "png" ? `out/${name}-frames/` : `out/${name}.${format}`;
}

/** Bits per second of a video at a quality preset, rounded to 10 kbit/s (at least 200 kbit/s). */
export function qualityBitrate(quality: Quality, width: number, height: number, fps: number): number {
  const bps = width * height * fps * BITS_PER_PIXEL[quality];
  return Math.max(200_000, Math.round(bps / 10_000) * 10_000);
}

export const gifColors = (quality: Quality = "medium"): number => GIF_COLORS[quality];
export const imageQuality = (quality: Quality | undefined, fallback: number): number => (quality ? IMAGE_QUALITY[quality] : fallback);

/** A scale of the picture, from 0.05 to 1 (renders do not upscale). */
export function parseScale(value: unknown, what = "scale"): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(/%$/, "")) / (String(value).endsWith("%") ? 100 : 1);
  if (!Number.isFinite(n) || n < 0.05 || n > 1) throw new ReelError("usage", `${what} is from 0.05 to 1, or 5% to 100% (got ${String(value)})`);
  return n;
}

/** The size of a scaled picture, in even pixels (encoders want them) and at least 2. */
export function scaledSize(width: number, height: number, scale = 1): { width: number; height: number } {
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return scale === 1 ? { width, height } : { width: even(width), height: even(height) };
}

/**
 * The frames a GIF keeps at `fps` (at most the video's): the video's frames `from` to `to - 1`
 * picked on the GIF's clock, and each one's delay in hundredths of a second (GIF's unit), carried
 * so the delays add up to the video's length.
 */
export function gifFrames(from: number, to: number, videoFps: number, fps: number): { frames: number[]; delays: number[] } {
  const rate = Math.min(videoFps, Math.max(1, fps));
  const seconds = (to - from) / videoFps;
  const count = Math.max(1, Math.round(seconds * rate));
  const frames: number[] = [];
  const delays: number[] = [];
  let shown = 0;
  for (let i = 0; i < count; i++) {
    frames.push(Math.min(to - 1, from + Math.floor((i * videoFps) / rate)));
    const end = Math.round(((i + 1) * 100) / rate);
    // Browsers draw a delay under 2/100 s as 1/10 s: keep each at 2 at least.
    delays.push(Math.max(2, end - shown));
    shown = end;
  }
  return { frames, delays };
}

/** The file of frame `frame` in a PNG sequence: `frame-00042.png` (five digits, or as many as the last frame needs). */
export function sequenceName(frame: number, last: number): string {
  return `frame-${String(frame).padStart(Math.max(5, String(last).length), "0")}.png`;
}
