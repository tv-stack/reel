// `reel sheet` in the page: draws frames one after the other and copies each, scaled down, into
// a grid on a 2D canvas, with its frame number and time; the grid is encoded once as an image.
import type { MountedStage } from "../draw/stage.ts";

export interface SheetOptions {
  frames: number[];
  /** Tiles per row. */
  columns: number;
  /** Width of a tile in pixels (its height keeps the video's shape). */
  tileWidth: number;
  /** Draw the title-safe area (this share of the picture) on each tile; 0 for none. */
  guides: number;
  /** Draw frames whose assets failed or whose texts do not fit (`reel check --sheet`, which reports them). */
  lenient?: boolean;
}

/** Draws the sheet of `frames` on a new canvas and returns it. */
export async function drawSheet(stage: MountedStage, source: HTMLCanvasElement, o: SheetOptions): Promise<HTMLCanvasElement> {
  const { width, height, fps } = stage.config;
  const tw = Math.round(o.tileWidth);
  const th = Math.round((tw * height) / width);
  const gap = 6;
  const cols = Math.max(1, Math.min(o.columns, o.frames.length));
  const rows = Math.ceil(o.frames.length / cols);
  const canvas = document.createElement("canvas");
  canvas.width = cols * tw + (cols + 1) * gap;
  canvas.height = rows * th + (rows + 1) * gap;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#202020";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  const font = Math.max(11, Math.round(tw / 26));
  ctx.font = `600 ${font}px ui-monospace, Menlo, monospace`;
  ctx.textBaseline = "middle";
  for (let i = 0; i < o.frames.length; i++) {
    const frame = o.frames[i]!;
    await stage.draw(frame, { lenient: o.lenient === true });
    const x = gap + (i % cols) * (tw + gap);
    const y = gap + Math.floor(i / cols) * (th + gap);
    ctx.drawImage(source, x, y, tw, th);
    if (o.guides > 0) {
      const m = (1 - o.guides) / 2;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 64, 64, 0.8)";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + tw * m + 0.5, y + th * m + 0.5, tw * (1 - 2 * m) - 1, th * (1 - 2 * m) - 1);
      ctx.restore();
    }
    const label = `#${frame}  ${(frame / fps).toFixed(2)}s`;
    const lw = ctx.measureText(label).width + font;
    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.fillRect(x, y + th - font * 1.6, lw, font * 1.6);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x + font / 2, y + th - font * 0.8);
  }
  return canvas;
}
