// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// SVG on the stage (@js-stack/reel/svg): a logo from an SVG string that zooms in (rasterized again
// as it grows, so it stays sharp), and vector shapes that draw themselves: a ring, a wave, a rule
// and a check mark. No files.
import { defineComposition, Easing, interpolate } from "@js-stack/reel";
import { circle, line, path, svg } from "@js-stack/reel/svg";

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect x="6" y="6" width="108" height="108" rx="28" fill="#5b5bf0"/>
  <path d="M38 34 L86 60 L38 86 Z" fill="#ffffff"/>
</svg>`;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 180,
  background: "#0f1222",
  async setup(stage) {
    const logo = await svg(stage, LOGO, { name: "logo", x: 260, y: 300, w: 240, h: 240 });
    const ring = circle(stage, { name: "ring", cx: 380, cy: 420, r: 170, stroke: "#9ea7ff", strokeWidth: 10, lineCap: "round", progress: 0 });
    const title = stage.node({ name: "title", x: 700, y: 311, w: 1000, text: "Sharp at any size", fontSize: 96, fontWeight: 800, color: "#ffffff" });
    const rule = line(stage, { name: "rule", x1: 700, y1: 451, x2: 1500, y2: 451, stroke: "#9ea7ff", strokeWidth: 6, progress: 0 });
    const sub = stage.node({ name: "subtitle", x: 700, y: 481, w: 1000, text: "SVG files and strings, paths, circles and lines", fontSize: 40, color: "#c9ccdf" });
    const wave = path(stage, {
      name: "wave",
      x: 192,
      y: 720,
      w: 1536,
      h: 160,
      d: "M0 80 C 192 0, 384 160, 576 80 S 960 0, 1152 80 S 1344 160, 1536 80",
      stroke: "#ffcf5c",
      strokeWidth: 8,
      lineCap: "round",
      progress: 0,
    });
    const check = path(stage, { name: "check", x: 1560, y: 300, w: 160, h: 160, d: "M24 84 L66 124 L136 40", stroke: "#4ade80", strokeWidth: 16, lineCap: "round", lineJoin: "round", progress: 0 });
    return (frame) => {
      const pop = interpolate(frame, [0, 40], [0.4, 1], { easing: Easing.out(Easing.back(1.4)) });
      logo.node.scale = frame < 120 ? pop : interpolate(frame, [120, 179], [1, 1.25]);
      logo.node.alpha = interpolate(frame, [0, 10], [0, 1]);
      ring.progress = interpolate(frame, [10, 60], [0, 1], { easing: Easing.inOut(Easing.cubic) });
      title.alpha = interpolate(frame, [20, 40], [0, 1]);
      rule.progress = interpolate(frame, [30, 60], [0, 1], { easing: Easing.out(Easing.cubic) });
      sub.alpha = interpolate(frame, [45, 65], [0, 1]);
      wave.progress = interpolate(frame, [50, 130], [0, 1], { easing: Easing.inOut(Easing.quad) });
      check.progress = interpolate(frame, [110, 135], [0, 1], { easing: Easing.out(Easing.cubic) });
    };
  },
});
