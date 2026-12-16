// What the export dialog asks the server for.
import type { ExportKind, RenderRequest } from "../api/types.ts";

export interface ExportForm {
  kind: ExportKind;
  output: string;
  range: "all" | "part";
  from: number;
  to: number;
  frame: number;
  count: number;
  content: "default" | "detail";
}

/** What a composition's exports are called: its folder for a `scene.ts`, else its file. */
export function baseName(composition: string): string {
  const [file = "", folder] = composition.split("/").toReversed();
  const own = file.replace(/\.[^.]*$/, "");
  return folder && /^(scene|index|main)$/.test(own) ? folder : own || "video";
}

/** The file an export goes to unless another is named. */
export const outputName = (name: string, kind: ExportKind): string => `out/${name}${kind === "video" ? ".mp4" : kind === "still" ? ".png" : "-sheet.jpg"}`;

/** The request of a form: only the fields its kind reads, a range's ends in order (the server's `to` is the frame after the last). `last` is the video's last frame. */
export function exportRequest(form: ExportForm, last: number): RenderRequest {
  const base = { kind: form.kind, output: form.output.trim() };
  if (form.kind === "still") return { ...base, frame: form.frame };
  if (form.kind === "sheet") return { ...base, count: form.count };
  const range = form.range === "part" ? { from: Math.max(0, Math.min(form.from, form.to)), to: Math.min(last, Math.max(form.from, form.to)) + 1 } : {};
  return { ...base, ...range, ...(form.content === "detail" ? { content: "detail" as const } : {}) };
}
