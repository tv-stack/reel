// The three charts growing in: bars, lines and a donut, with their labels and values.
import { defineComposition } from "@js-stack/reel";
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";

const sales = [
  { label: "North", value: 120 },
  { label: "South", value: 80 },
  { label: "East", value: 150 },
  { label: "West", value: 60 },
];

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 60,
  background: "#0b1220",
  setup(stage) {
    barChart(stage, { x: 120, y: 80, w: 780, h: 420, title: "Sales by region", data: sales });
    barChart(stage, { x: 1000, y: 80, w: 820, h: 420, data: sales, horizontal: true, from: 10 });
    lineChart(stage, {
      x: 120,
      y: 580,
      w: 960,
      h: 420,
      labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
      series: [
        { label: "Visits", values: [20, 35, 30, 50, 65, 80] },
        { label: "Sign-ups", values: [5, 12, 18, 22, 30, 41] },
      ],
    });
    pieChart(stage, { x: 1200, y: 580, w: 640, h: 420, data: sales, donut: 0.55, from: 5 });
  },
});
