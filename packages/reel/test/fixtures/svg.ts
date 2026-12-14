// SVG on the stage: a logo from a string that zooms (rasterized again as it grows), a file, and
// shapes whose stroke draws itself.
import { defineComposition, interpolate } from "@js-stack/reel";
import { circle, line, path, svg } from "@js-stack/reel/svg";

const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#ff5533"/><path d="M30 50 L45 65 L72 35" stroke="#ffffff" stroke-width="8" fill="none"/></svg>`;

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#101820",
  async setup(stage) {
    const mark = await svg(stage, logo, { x: 20, y: 20, w: 60, h: 60, name: "logo" });
    await svg(stage, "/badge.svg", { x: 100, y: 20, w: 60, h: 30 });
    const ring = circle(stage, { cx: 220, cy: 50, r: 30, stroke: "#33ccff", strokeWidth: 6, lineCap: "round" });
    const wave = path(stage, { x: 20, y: 110, w: 280, h: 60, d: "M0 30 C 40 0, 80 60, 140 30 S 240 0, 280 30", stroke: "#ffcc00", strokeWidth: 4 });
    const rule = line(stage, { x1: 180, y1: 100, x2: 300, y2: 100, stroke: "#ffffff", strokeWidth: 2 });
    return (frame) => {
      mark.node.scale = interpolate(frame, [0, 59], [1, 2]);
      ring.progress = interpolate(frame, [0, 40], [0, 1]);
      wave.progress = interpolate(frame, [10, 50], [0, 1]);
      rule.progress = interpolate(frame, [0, 20], [0, 1]);
    };
  },
});
