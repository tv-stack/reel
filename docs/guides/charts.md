# Charts

`@js-stack/reel/charts` makes bar, line and pie (or donut) charts of reel nodes. Each grows in
over frames. Bars, labels, values and legends are ordinary nodes, so `reel check` reads every
text of a chart (a label cut for lack of room is a `text-overflow`, named after the chart).

```ts
import { defineComposition } from "@js-stack/reel";
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";
import data from "./data.json";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 210, background: "#0b1220",
  setup(stage) {
    barChart(stage, { x: 192, y: 140, w: 760, h: 400, title: "By region", data: data.regions });
    pieChart(stage, { x: 1040, y: 140, w: 688, h: 400, data: data.devices, donut: 0.6, from: 30 });
    lineChart(stage, {
      x: 192, y: 620, w: 1536, h: 380,
      labels: data.months, series: data.series, from: 60, durationInFrames: 60,
    });
  },
});
```

## What every chart takes

| Prop | What | Default |
| --- | --- | --- |
| `x`, `y`, `w`, `h` | The whole chart's box (title, labels and legend inside it) | required `w`, `h` |
| `title` | A bold title above the chart | none |
| `from` | The frame (of the stage it is made on) where it starts to grow | `0` |
| `durationInFrames` | Frames each item takes to grow (`0`: whole from the start) | `30` |
| `stagger` | Frames between the starts of two items | `4` |
| `easing` | The growth's easing | ease out (cubic) |
| `colors` | The items' colors, in order | a palette for dark and light backgrounds |
| `textColor`, `lineColor` | Labels and values; axis and grid lines | white; white at 30 % |
| `fontFamily`, `fontSize` | The texts' font; their size | from the chart's size, never under 24 px at 1080p |
| `format` | How a value is written | `1,234.5` |
| `name` | The name of its nodes in `reel check` | the kind of chart |

Data is plain arrays, often imported from a JSON file: `{ label, value, color? }` for bars and
pies, and `labels` plus `series: [{ label, values, color? }]` for lines.

## Bar charts

`barChart(stage, props)`: columns with their labels below (up to two lines each) and their value
above, counting up as the bar grows in its own steps (whole numbers for a whole number). With
`horizontal: true`, bars grow to the right with labels on the left. `max` sets the value of a
full bar (default the largest), `values: false` hides the values, `radius` rounds the bars.
Values are 0 or more.

## Line charts

`lineChart(stage, props)`: each series draws itself from left to right (the next one `stagger`
frames later), and each point's dot appears as the line reaches it. The y axis goes from 0 (or
the smallest value, when below) up to a round value, with `gridLines` (default 4) lines at a
round step and their values on the left; `min` and `max` set it. Labels along x are centered
under their points (every second one when they do not fit). Two series or more get a legend.

## Pie and donut charts

`pieChart(stage, props)`: the slices sweep in clockwise from the top. `donut` (0 to 0.95) is the
hole as a share of the radius. A legend beside the pie gives each label and its share
(`formatShare`, default `42%`); `legend: false` leaves it out.

## Timing, sequences and adapters

A chart follows the timeline of the stage it is made on: in `stage.sequence(...)`, `from` counts
from the sequence's start. Each returns `{ node, texts, progress(frame, i?) }`: move, scale or
fade `node` in a pose to animate the whole chart.

In Solid and React, make the chart in `setup` (it gets the stage) and place it with
`<StageNode node={chart.node} />` from `@js-stack/reel/solid` or `@js-stack/reel/react`. Its
`from` then counts on the video's timeline.
