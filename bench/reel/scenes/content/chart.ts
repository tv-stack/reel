// Charts, 10 s at 1080p30: a bar chart, a donut and a two-line chart growing in on their own
// beats, then a second set of bars counting up. Every label and value is a text node and every
// line, arc and stroke is an SVG shape rasterized as it grows. For bench/content.mjs.
import { defineComposition, interpolate } from "@js-stack/reel";
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#0b1220",
  setup(stage) {
    const heading = stage.node({ x: 192, y: 70, w: 1536, text: "The year in numbers", fontSize: 64, fontWeight: 800, color: "#ffffff" });
    barChart(stage, { x: 192, y: 190, w: 760, h: 380, title: "Members by region (k)", data: [
      { label: "Europe", value: 412 }, { label: "Americas", value: 356 }, { label: "Asia", value: 298 }, { label: "Africa", value: 121 }, { label: "Oceania", value: 64 },
    ], from: 10 });
    pieChart(stage, { x: 1040, y: 190, w: 688, h: 380, title: "Viewing by device", data: [
      { label: "TV", value: 46 }, { label: "Phone", value: 31 }, { label: "Laptop", value: 17 }, { label: "Tablet", value: 6 },
    ], donut: 0.58, from: 40 });
    lineChart(stage, { x: 192, y: 630, w: 1536, h: 380, labels: MONTHS, series: [
      { label: "Streams (M)", values: [12, 14, 13, 17, 19, 22, 26, 25, 28, 31, 35, 39] },
      { label: "Downloads (M)", values: [8, 9, 11, 10, 12, 13, 15, 17, 16, 18, 20, 23] },
    ], from: 70, durationInFrames: 90, stagger: 20 });
    const fade = stage.cover("#000000");
    return (frame) => {
      heading.alpha = interpolate(frame, [0, 15], [0, 1]);
      fade.alpha = interpolate(frame, [285, 299], [0, 1]);
    };
  },
});
