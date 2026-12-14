// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// Charts from data.json (@js-stack/reel/charts): a bar chart, a line chart and a donut, each
// growing in on its own beat. Their labels and values are text nodes: `reel check` reads them.
import { defineComposition, interpolate } from "@js-stack/reel";
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";
import data from "./data.json";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 210,
  background: "#0b1220",
  setup(stage) {
    const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: data.title, fontSize: 64, fontWeight: 800, color: "#ffffff" });
    barChart(stage, { name: "regions", x: 192, y: 190, w: 760, h: 380, title: "Members by region (k)", data: data.regions, from: 10 });
    pieChart(stage, { name: "devices", x: 1040, y: 190, w: 688, h: 380, title: "Viewing by device", data: data.devices, donut: 0.58, from: 40 });
    lineChart(stage, { name: "growth", x: 192, y: 630, w: 1536, h: 380, labels: data.months, series: data.series, from: 70, durationInFrames: 60, stagger: 15 });
    const fade = stage.cover("#000000");
    return (frame) => {
      heading.alpha = interpolate(frame, [0, 15], [0, 1]);
      fade.alpha = interpolate(frame, [195, 209], [0, 1]);
    };
  },
});
