// Dark text on a light badge, then a fade to black with a cover: not a contrast problem.
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 90,
  background: "#101820",
  setup(stage) {
    stage.node({ x: 220, y: 140, w: 200, h: 80, radius: 12, color: "#f5c518" });
    stage.node({ x: 240, y: 156, w: 160, text: "8.7", fontSize: 40, textAlign: "center", color: "#111111" });
    const black = stage.cover("#000000");
    return (frame) => {
      black.alpha = interpolate(frame, [50, 89], [0, 1]);
    };
  },
});
