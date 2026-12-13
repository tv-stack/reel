// Scene (a): moving title text. 1920x1080, 30 fps, 10 s.
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#0b0d17",
  setup(stage) {
    const { fps, durationInFrames } = stage.config;
    const bg = stage.node({ w: 1920, h: 1080, color: "#141a33", colorEnd: "#3a1030", gradient: "vertical" });
    const bar = stage.node({ x: 160, y: 500, w: 0, h: 8, radius: 4, color: "#f5c518" });
    const title = stage.node({ x: 160, y: 330, text: "THE LAST LIGHTHOUSE", fontSize: 128, fontWeight: "800", color: "#ffffff" });
    const subtitle = stage.node({ x: 160, y: 540, w: 1600, text: "A film about the sea, the dark and the people who keep watch", fontSize: 44, color: "#c9cbe0" });
    const ticker = stage.node({ y: 940, text: "IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026", fontSize: 36, color: "#8088b0" });

    return (frame) => {
      const enter = spring({ frame, fps, config: { damping: 14 } });
      title.x = interpolate(enter, [0, 1], [-1400, 160], { extrapolateRight: "extend" });
      title.scale = interpolate(frame, [0, durationInFrames], [1, 1.06]);
      bar.w = interpolate(frame, [15, 45], [0, 640], { easing: Easing.out(Easing.cubic) });
      const out = interpolate(frame, [durationInFrames - 30, durationInFrames - 1], [1, 0]);
      subtitle.alpha = Math.min(interpolate(frame, [30, 60], [0, 1]), out);
      subtitle.y = interpolate(frame, [30, 60], [580, 540], { easing: Easing.out(Easing.quad) });
      ticker.x = interpolate(frame, [0, durationInFrames], [1920, -1400]);
      bg.alpha = out;
      title.alpha = out;
      bar.alpha = out;
      ticker.alpha = out;
    };
  },
});
