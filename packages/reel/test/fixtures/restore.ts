// Pictures shown in some frames only (blurs that cross-fade, a node whose src changes), for the
// browser test that loses the WebGL context: `restore-lost.ts` is the same scene, lost once.
import { defineComposition, interpolate } from "@js-stack/reel";
import type { Stage } from "@js-stack/reel";

export async function scene(stage: Stage, lose: boolean) {
  // Made first, so the picture it shows from frame 20 on comes first on the atlas after a restore
  // unless the pictures go back in the order of a new page.
  const sharp = await stage.blur("/photo.jpg", 12);
  const soft = await stage.blur("/photo.jpg", 18);
  const inset = stage.node({ name: "inset", x: 160, y: 0, w: 173, h: 97, src: sharp });
  const photo = await stage.variableBlur("/photo.jpg", 24, { name: "photo", w: 160, h: 90, fit: "cover" });
  if (lose) {
    // Lost at the first frame drawn (the GPU process restarting, as it does on machines without a
    // GPU) and restored a little later, while the frame waits for its pictures.
    const canvas = document.querySelector("canvas")!;
    const gl = (canvas.getContext("webgl") ?? canvas.getContext("webgl2"))!;
    const ext = gl.getExtension("WEBGL_lose_context")!;
    let lost = false;
    stage.onFrame(() => {
      if (lost) return;
      lost = true;
      ext.loseContext();
      setTimeout(() => ext.restoreContext(), 30);
    });
  }
  return (frame: number) => {
    photo.radius = interpolate(frame, [0, 59], [0, 24]);
    inset.src = frame < 20 ? sharp : soft;
  };
}

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  setup: (stage) => scene(stage, false),
});
