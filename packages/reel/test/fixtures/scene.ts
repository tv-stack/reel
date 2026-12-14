// A small scene for the browser tests: shapes, text, a spring and seeded random positions.
import { defineComposition, interpolate, random, spring } from "@js-stack/reel";

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#101820",
  setup(stage) {
    const dots = Array.from({ length: 12 }, (_, i) =>
      stage.node({ w: 12, h: 12, radius: 6, color: i % 2 ? "#ff7a00" : "#00c2ff" }),
    );
    const title = stage.node({ x: 20, y: 70, w: 280, text: "Same frame, same pixels", fontSize: 22, color: "#ffffff" });
    const bar = stage.node({ x: 20, y: 140, h: 8, radius: 4, gradient: "horizontal", color: "#ff3d7f", colorEnd: "#7a5cff" });
    stage.sequence({ from: 30 }, (s) => {
      const late = s.node({ x: 260, y: 20, w: 40, h: 40, radius: 8, color: "#9be564" });
      return (local) => {
        late.alpha = interpolate(local, [0, 10], [0, 1]);
      };
    });
    return (frame) => {
      dots.forEach((d, i) => {
        d.x = 10 + random(`x${i}`) * 290 + Math.sin((frame + i * 7) / 9) * 8;
        d.y = 10 + random(`y${i}`) * 40;
      });
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-300, 20]);
      bar.w = interpolate(frame, [0, 59], [10, 280]);
    };
  },
});
