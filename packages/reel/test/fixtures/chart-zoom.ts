// A line chart seen through a zoom, as the studio's preview zooms in: each frame scales the
// chart up around one point. Frames 0 to 4 show only its dots, frames 5 to 9 only its line, at
// the same five zooms, so a test can find each dot and look at the line under its middle. The
// line's raster is wider than its cap (4096 px) from a zoom of about 2.4 on.
import { defineComposition } from "@js-stack/reel";
import { lineChart } from "@js-stack/reel/charts";

export const ZOOMS = [1, 1.5, 2.5, 3.5, 5];

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 10,
  background: "#000000",
  setup(stage) {
    const zoom = stage.node({ x: 0, y: 0, w: 1920, h: 1080, pivotX: 0, pivotY: 0 });
    const chart = lineChart(
      stage,
      {
        x: 60,
        y: 300,
        w: 1800,
        h: 420,
        min: 0,
        max: 100,
        gridLines: 0,
        durationInFrames: 0,
        labels: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
        series: [{ label: "Value", values: [62, 38, 57, 41, 64, 36, 59, 43, 61, 40], color: "#ff3366" }],
      },
      zoom,
    );
    // The dots are the chart's only round nodes (one series: no legend).
    const dots = chart.node.children.filter((n) => n.radius > 0);
    const rest = chart.node.children.filter((n) => n.radius === 0);
    return (frame) => {
      const s = ZOOMS[frame % 5]!;
      // Zoomed around (960, 510): that point stays where it is.
      zoom.scale = s;
      zoom.x = 960 - s * 960;
      zoom.y = 510 - s * 510;
      for (const n of rest) n.alpha = frame < 5 ? 0 : 1;
      for (const n of dots) n.alpha = frame < 5 ? 1 : 0;
    };
  },
});
