// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A stats video from data.json: a title with a logo and three counters that count up, then a bar
// chart, then a line chart and a donut. The parts hand over with a slide and a wipe, and the
// video fades out. Change data.json: the charts, labels and counters follow.
import { defineComposition, Easing, interpolate, seconds } from "@js-stack/reel";
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";
import { svg } from "@js-stack/reel/svg";
import { slide, transitionSeries, wipe } from "@js-stack/reel/transitions";
import data from "./data.json";

const FPS = 30;
const PART = seconds(4, FPS);
const HANDOVER = 20;
const LENGTH = 3 * PART - 2 * HANDOVER;
const SAFE_X = 192;
const BG = ["#141a33", "#1f2a52"] as const;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: BG[0],
  setup(stage) {
    const background = (s: typeof stage) => s.node({ name: "background", w: 1920, h: 1080, color: BG[0], colorEnd: BG[1] });
    transitionSeries(stage, [
      {
        durationInFrames: PART,
        transition: slide({ durationInFrames: HANDOVER, push: true }),
        async build(s) {
          background(s);
          const logo = await svg(s, data.logo, { name: "logo", x: SAFE_X, y: 170, w: 140, h: 140 });
          const title = s.node({ name: "title", x: SAFE_X + 180, y: 170, w: 1300, text: data.title, fontSize: 88, fontWeight: 800, color: "#ffffff" });
          const sub = s.node({ name: "subtitle", x: SAFE_X + 180, y: 275, w: 1300, text: data.subtitle, fontSize: 40, color: "#c9cde6" });
          const width = Math.floor((1920 - 2 * SAFE_X - 2 * 60) / data.counters.length);
          const counters = data.counters.map((c, i) => {
            const x = SAFE_X + i * (width + 60);
            const box = s.node({ name: `counter ${c.label}`, x, y: 480, w: width, h: 300, radius: 24, color: "#ffffff14" });
            const value = s.node({ name: `value ${c.label}`, x: 40, y: 50, w: width - 80, text: "0", fontSize: 110, fontWeight: 800, color: "#ffd166" }, box);
            s.node({ name: `label ${c.label}`, x: 40, y: 200, w: width - 80, text: c.label, fontSize: 40, color: "#ffffff" }, box);
            return { c, box, value };
          });
          return (f) => {
            logo.node.scale = interpolate(f, [0, 20], [0.6, 1], { easing: Easing.out(Easing.back(1.6)) });
            logo.node.alpha = interpolate(f, [0, 10], [0, 1]);
            title.alpha = interpolate(f, [5, 20], [0, 1]);
            sub.alpha = interpolate(f, [12, 27], [0, 1]);
            counters.forEach(({ c, box, value }, i) => {
              const t = interpolate(f, [20 + i * 8, 70 + i * 8], [0, 1], { easing: Easing.out(Easing.cubic) });
              box.alpha = interpolate(f, [20 + i * 8, 30 + i * 8], [0, 1]);
              value.text = `${Math.round(c.value * t).toLocaleString("en-US")}${c.suffix}`;
            });
          };
        },
      },
      {
        durationInFrames: PART,
        transition: wipe({ durationInFrames: HANDOVER }),
        build(s) {
          background(s);
          barChart(s, { name: "bars", x: SAFE_X, y: 140, w: 1920 - 2 * SAFE_X, h: 800, title: data.bars.title, data: data.bars.data, from: HANDOVER, fontSize: 40 });
        },
      },
      {
        durationInFrames: PART,
        build(s) {
          background(s);
          lineChart(s, { name: "trend", x: SAFE_X, y: 140, w: 840, h: 800, title: data.trend.title, labels: data.trend.labels, series: data.trend.series, from: HANDOVER, durationInFrames: 45, fontSize: 34 });
          pieChart(s, { name: "share", x: 1100, y: 140, w: 1920 - SAFE_X - 1100, h: 800, title: data.share.title, data: data.share.data, donut: 0.6, from: HANDOVER + 20, fontSize: 34 });
        },
      },
    ]);
    const fade = stage.cover("#000000");
    return (frame) => {
      fade.alpha = interpolate(frame, [LENGTH - 15, LENGTH - 1], [0, 1]);
    };
  },
});
