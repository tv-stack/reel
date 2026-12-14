// The player inside `reel preview`'s frame: one composition mounted on a canvas in an iframe of
// the studio page, drawing the frames the studio asks for. Messages (postMessage, both ways):
// the studio sends `{ type: "draw", frame }`; the player answers `ready` (with the config),
// `drawn` (the frame now on the canvas, and the warnings) or `error` (a PageError). A new
// version of the composition is a new iframe: the studio swaps it in once it has drawn.
import type { Composition } from "../core/composition.ts";
import { mountStage, type MountedStage, type Stage } from "../draw/stage.ts";
import { pageError } from "../browser/runtime.ts";

/** What the player posts to the studio. */
export type PlayerMessage =
  | { type: "ready"; config: { width: number; height: number; fps: number; durationInFrames: number }; ms: number }
  | { type: "drawn"; frame: number; warnings: string[]; ms: number }
  | { type: "error"; error: ReturnType<typeof pageError> };

const post = (m: PlayerMessage) => parent.postMessage({ reel: m }, "*");

/** Loads the composition (`load` imports it), mounts it and draws what the studio asks for. */
export async function play(load: () => Promise<{ default: Composition<Stage> }>): Promise<void> {
  const t0 = performance.now();
  // Transparent on the studio's dark page (a light color scheme would paint the frame white).
  document.documentElement.style.cssText = "color-scheme:dark;background:transparent";
  document.body.style.cssText = "margin:0;background:transparent;overflow:hidden;display:grid;place-items:center;height:100vh";
  const canvas = document.createElement("canvas");
  // The canvas keeps the video's pixels; CSS fits it in the frame.
  canvas.style.cssText = "max-width:100vw;max-height:100vh;width:auto;height:auto;display:block";
  document.body.append(canvas);
  let stage: MountedStage;
  try {
    const composition = (await load()).default;
    stage = await mountStage(composition, canvas);
  } catch (e) {
    const error = pageError(e, "setup-failed");
    if (error.message.startsWith("composition: ")) error.code = "composition-invalid";
    post({ type: "error", error });
    return;
  }
  const { width, height, fps, durationInFrames } = stage.config;
  post({ type: "ready", config: { width, height, fps, durationInFrames }, ms: Math.round(performance.now() - t0) });

  // Draws one frame at a time; asks that come while drawing are merged into the last one.
  let wanted: number | null = null;
  let busy = false;
  const pump = async () => {
    if (busy) return;
    busy = true;
    while (wanted !== null) {
      const frame = wanted;
      wanted = null;
      const d0 = performance.now();
      try {
        await stage.draw(frame, { lenient: true });
        post({ type: "drawn", frame, warnings: stage.takeWarnings(), ms: Math.round(performance.now() - d0) });
      } catch (e) {
        post({ type: "error", error: pageError(e, "pose-failed") });
      }
    }
    busy = false;
  };
  addEventListener("message", (e: MessageEvent) => {
    const m = (e.data as { reel?: { type: string; frame: number } } | null)?.reel;
    if (m?.type !== "draw") return;
    wanted = Math.max(0, Math.min(durationInFrames - 1, Math.round(m.frame)));
    void pump();
  });
}
