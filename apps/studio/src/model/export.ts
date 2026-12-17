// What the export dialog asks the server for.
import type { ExportKind, ExportQuality, RenderRequest } from "../api/types.ts";

export interface ExportForm {
  kind: ExportKind;
  output: string;
  range: "all" | "part";
  from: number;
  to: number;
  frame: number;
  count: number;
  content: "default" | "detail";
  /** A preset for MP4, WebM, GIF and a JPEG or WebP still. Default `high`. */
  quality?: ExportQuality;
  /** GIF and PNG sequence: the picture's scale. Default 1 (GIF: 0.5). */
  scale?: number;
  /** GIF: frames per second. Default 15. */
  fps?: number;
  /** WebM: keep transparency. Default true. */
  alpha?: boolean;
}

/** The kinds of the dialog's tabs, in order. */
export const EXPORT_KINDS: readonly ExportKind[] = ["video", "webm", "gif", "sequence", "still", "sheet"];
export const EXPORT_QUALITIES: readonly ExportQuality[] = ["low", "medium", "high", "max"];
export const GIF_FPS: readonly number[] = [10, 15, 24, 30];
export const EXPORT_SCALES: readonly number[] = [1, 0.5, 0.25];

/** Kinds that render a range of frames. */
export const isRange = (kind: ExportKind): boolean => kind === "video" || kind === "webm" || kind === "gif" || kind === "sequence";
/** Kinds a quality preset changes. */
export const hasQuality = (kind: ExportKind): boolean => kind === "video" || kind === "webm" || kind === "gif" || kind === "still";

/** What a composition's exports are called: its folder for a `scene.ts`, else its file. */
export function baseName(composition: string): string {
  const [file = "", folder] = composition.split("/").toReversed();
  const own = file.replace(/\.[^.]*$/, "");
  return folder && /^(scene|index|main)$/.test(own) ? folder : own || "video";
}

const SUFFIX: Record<ExportKind, string> = { video: ".mp4", webm: ".webm", gif: ".gif", sequence: "-frames/", still: ".png", sheet: "-sheet.jpg" };

/** The file (or, for a PNG sequence, the folder) an export goes to unless another is named. */
export const outputName = (name: string, kind: ExportKind): string => `out/${name}${SUFFIX[kind]}`;

/** An output after the kind changes: the default stays the default, and a name of one's own keeps its stem with the new kind's ending. */
export function retarget(output: string, name: string, from: ExportKind, to: ExportKind): string {
  if (output === outputName(name, from)) return outputName(name, to);
  const stem = output.trim().replace(/(-frames\/?|-sheet\.jpg|\/|\.[^./]*)$/i, "");
  return `${stem || `out/${name}`}${SUFFIX[to]}`;
}

/** The request of a form: only the fields its kind reads, a range's ends in order (the server's `to` is the frame after the last). `last` is the video's last frame. */
export function exportRequest(form: ExportForm, last: number): RenderRequest {
  const base: RenderRequest = { kind: form.kind, output: form.output.trim() };
  if (hasQuality(form.kind) && form.quality) base.quality = form.quality;
  if (form.kind === "still") return { ...base, frame: form.frame };
  if (form.kind === "sheet") return { ...base, count: form.count };
  const range = form.range === "part" ? { from: Math.max(0, Math.min(form.from, form.to)), to: Math.min(last, Math.max(form.from, form.to)) + 1 } : {};
  if (form.kind === "gif") return { ...base, ...range, fps: form.fps ?? 15, scale: form.scale ?? 0.5 };
  if (form.kind === "sequence") return { ...base, ...range, ...(form.scale && form.scale !== 1 ? { scale: form.scale } : {}) };
  if (form.kind === "webm") return { ...base, ...range, ...(form.alpha === false ? { alpha: false } : {}) };
  return { ...base, ...range, ...(form.content === "detail" ? { content: "detail" as const } : {}) };
}
