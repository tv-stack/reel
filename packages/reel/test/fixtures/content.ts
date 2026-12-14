// A chart, a clip and an SVG on the stage; solid-content.tsx and react-content.tsx place the same
// nodes with <StageNode>, and must draw the same pixels.
import { defineComposition } from "@js-stack/reel";
import { barChart } from "@js-stack/reel/charts";
import { svg } from "@js-stack/reel/svg";
import { video } from "@js-stack/reel/video";

export const data = [
  { label: "A", value: 3 },
  { label: "B", value: 5 },
  { label: "C", value: 2 },
];
export const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#ff5533"/></svg>`;

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#101820",
  async setup(stage) {
    stage.node({ x: 0, y: 0, w: 320, h: 180, color: "#182430" });
    barChart(stage, { x: 20, y: 20, w: 160, h: 140, data, fontSize: 16 });
    await video(stage, "/clip.mp4", { x: 200, y: 20, w: 100, h: 56, from: 10, muted: true });
    await svg(stage, logo, { x: 220, y: 100, w: 60, h: 60 });
  },
});
