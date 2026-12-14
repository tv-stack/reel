# Clips, SVG, charts and transitions

Four opt-in entries add content beyond text, images and boxes. Each is made in `setup` with the
stage (or a sequence's stage), follows that stage's timeline by itself, and keeps every frame a
function of `frame` (stills, parallel and `--deterministic` renders agree).

## A clip in the video: `@js-stack/reel/video`

```ts
import { video } from "@js-stack/reel/video";
const clip = await video(stage, "/clip.mp4", {
  from: 30,            // frame where it starts (on this stage's timeline)
  trimStart: 2,        // seconds cut from the file's start
  duration: 4,         // seconds of the file played (default: to its end)
  playbackRate: 1, loop: false, volume: 0.8, muted: false, fadeIn: 0, fadeOut: 0.5,
  x: 960, y: 200, w: 768, h: 432, radius: 24, fit: "cover",
});
// pose: clip.node.alpha = ...
```

- The node is hidden before `from`. A clip that is not looped holds its last picture after it
  ends: `reel check` says `video-ended` while its node is still shown. Fade it out, end its
  sequence, loop it, or play a longer part.
- Its sound joins the soundtrack and stops at the end of the stage's timeline (a sequence's end).
- In JSX: `loadVideo(stage, src, timing)` in `setup`, then `<view src={clip.at(frame - from)} />`,
  or `<StageNode node={clip.node} />` for `video()`'s node.
- Files: what the browser decodes (MP4 H.264, WebM VP9, AV1). Put them in `public/`. No video in
  the repository: examples make theirs with a `tools/` script.

## SVG and shapes: `@js-stack/reel/svg`

```ts
import { circle, line, path, svg } from "@js-stack/reel/svg";
const logo = await svg(stage, "/logo.svg", { x: 200, y: 200, w: 240, h: 240 });   // or "<svg ...>"
const ring = circle(stage, { cx: 320, cy: 320, r: 160, stroke: "#9ea7ff", strokeWidth: 10 });
const rule = line(stage, { x1: 600, y1: 400, x2: 1400, y2: 400, stroke: "#fff", strokeWidth: 4 });
const wave = path(stage, { x: 0, y: 700, w: 1920, h: 160, d: "M0 80 C ...", stroke: "#fc0", strokeWidth: 8 });
// pose: ring.progress = interpolate(frame, [0, 40], [0, 1]); logo.node.scale = ...
```

- SVGs stay sharp when they scale: they are rasterized again at the drawn size (in steps).
- `progress` (0 to 1) draws a stroke from its start. `d` is in the node's own pixels.
- Write titles as text nodes, not SVG `<text>` (an SVG uses system fonts and `reel check` cannot
  read it).

## Charts: `@js-stack/reel/charts`

```ts
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";
barChart(stage, { x: 192, y: 140, w: 760, h: 400, title: "By region", data: [{ label: "EU", value: 3 }] });
lineChart(stage, { x: 192, y: 620, w: 1536, h: 380, labels: ["Jan", "Feb"], series: [{ label: "A", values: [1, 2] }], from: 60 });
pieChart(stage, { x: 1040, y: 140, w: 688, h: 400, data, donut: 0.6, from: 30 });
```

- `from`, `durationInFrames` (30), `stagger` (4), `easing` time the grow-in.
- `x y w h` hold the whole chart (title, labels, legend). Keep it inside the title-safe area.
- Every label and value is a text node named after the chart (`bar chart label EU`): read
  `reel check`'s `text-overflow` for a label too long, and widen the chart or shorten the label.
- The font size defaults from the chart's size and never goes under 24 px at 1080p.

## Transitions: `@js-stack/reel/transitions`

```ts
import { crossfade, fade, slide, transitionSeries, wipe } from "@js-stack/reel/transitions";
transitionSeries(stage, [
  { durationInFrames: 80, build: intro, transition: fade({ durationInFrames: 20 }) },
  { durationInFrames: 80, build: facts, transition: slide({ push: true }) },
  { durationInFrames: 60, build: outro },
]);
// build = (s) => { s.node(...); return (local) => { ... } }   // local: 0 at the part's start
```

- A transition of `n` frames overlaps the two parts by `n`: the series lasts the parts' sum minus
  the transitions'. Set `durationInFrames` of the composition to match.
- `fade` dips to `color` (black); `crossfade` fades the next part in (give each part a full
  background); `slide` (`direction`, `push`); `wipe` (`direction`).
- JSX: `<TransitionSeries>` and `<TransitionSeries.Sequence durationInFrames transition={fade()}>`
  from `@js-stack/reel/solid/transitions` or `@js-stack/reel/react/transitions`.
- Look at the hand-overs with `reel sheet scene.ts --frames <the middle of each>`.
