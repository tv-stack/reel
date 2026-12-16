// The preview's live pixels: the last frame the player sent, as a tv-ui live source. A bitmap is
// uploaded when the app draws its next frame, so the one before stays open until another two came.
import { createLiveSource } from "@tv-ui/component";

export function createScreen() {
  const source = createLiveSource(null);
  const open: ImageBitmap[] = [];
  return {
    source,
    show(bitmap: ImageBitmap) {
      open.push(bitmap);
      source.update(bitmap);
      while (open.length > 2) open.shift()!.close();
    },
  };
}
export type Screen = ReturnType<typeof createScreen>;
