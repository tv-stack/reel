// The preview's live pixels: the last frame the player sent, as a tv-ui live source. A bitmap is
// uploaded when the app draws its next frame, so the one before stays open until another two came.
// With it, the part of the video it holds (`view`: the whole video, or the part a zoomed preview
// shows) and the canvas's device pixels per CSS pixel the preview draws for (`pixelRatio`).
import { createLiveSource } from "@tv-ui/component";
import { cell } from "../lib/cell.ts";
import type { PreviewView } from "../api/types.ts";

export function createScreen() {
  const source = createLiveSource(null);
  const open: ImageBitmap[] = [];
  const view = cell<PreviewView | null>(null);
  const pixelRatio = cell(typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1);
  return {
    source,
    view,
    pixelRatio,
    show(bitmap: ImageBitmap, shown?: PreviewView) {
      open.push(bitmap);
      source.update(bitmap);
      view.set(shown ?? null);
      while (open.length > 2) open.shift()!.close();
    },
  };
}
export type Screen = ReturnType<typeof createScreen>;
