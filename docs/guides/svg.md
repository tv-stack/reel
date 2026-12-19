# SVG and shapes

`@js-stack/reel/svg` draws SVG on the stage: a file or a string as an image node, and simple
vector shapes (a path, a circle, a line) with a stroke that can draw itself.

```ts
import { defineComposition, interpolate } from "@js-stack/reel";
import { circle, line, path, svg } from "@js-stack/reel/svg";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150,
  async setup(stage) {
    const logo = await svg(stage, "/logo.svg", { x: 200, y: 200, w: 240, h: 240 });
    const ring = circle(stage, { cx: 320, cy: 320, r: 160, stroke: "#9ea7ff", strokeWidth: 10 });
    const rule = line(stage, { x1: 600, y1: 400, x2: 1400, y2: 400, stroke: "#ffffff", strokeWidth: 4 });
    const wave = path(stage, {
      x: 200, y: 700, w: 1520, h: 160,
      d: "M0 80 C 380 0, 760 160, 1140 80 S 1520 0, 1520 80",
      stroke: "#ffcf5c", strokeWidth: 8, lineCap: "round",
    });
    return (frame) => {
      logo.node.scale = interpolate(frame, [0, 149], [1, 1.5]);
      ring.progress = interpolate(frame, [0, 40], [0, 1]);
      rule.progress = interpolate(frame, [20, 50], [0, 1]);
      wave.progress = interpolate(frame, [30, 120], [0, 1]);
    };
  },
});
```

## SVG images

`svg(stage, source, props?)`: `source` is SVG markup (it starts with `<`) or the URL of a file in
`public/`. It returns `{ node, markup, width, height, src(w, h) }`; the node defaults to the
SVG's own size (`width`/`height`, else its `viewBox`).

The SVG is rasterized at the size its node is drawn: its `w` and `h` times its scale and its
parents' scales (and, in the studio's preview, the size the preview shows it at), rounded up to steps of about 19 % (2^(1/4)). A zoom from 1 to 2 rasterizes it
four times, not on every frame, and it is never drawn bigger than its raster, so it stays sharp.
A raster is at most 4096 pixels on a side: a bigger one (a wide chart zoomed far in) shrinks on
both sides by the same share, so the drawing keeps its shape and is only a little softer.
The raster happens on a canvas kept on the CPU: every process draws the same pixels.

An SVG keeps its own aspect ratio inside the node (its `preserveAspectRatio`, centered by
default). Text inside an SVG uses the fonts the system has, not the ones loaded with
`stage.font`: write titles as text nodes. External references (`<image href>` to another file)
are not loaded; inline them as data URLs.

## Shapes

| Shape | Props |
| --- | --- |
| `path(stage, props)` | `d` (in the node's own pixels, 0, 0 at its top left) and the node's `x y w h` |
| `circle(stage, props)` | `cx`, `cy`, `r` (the box is made around it, with room for the stroke) |
| `line(stage, props)` | `x1`, `y1`, `x2`, `y2` (round caps by default) |

Every shape takes `fill`, `stroke`, `strokeWidth` (2 when there is a stroke), `lineCap`,
`lineJoin`, `progress` (0 to 1: the share of the stroke drawn from its start; a circle starts at
the top and goes clockwise), and the node's look (`alpha`, `scale`, `name`...). They return a
`Shape` whose `d`, `fill`, `stroke`, `strokeWidth` and `progress` can be set in a pose: it is drawn
again for the new values. `arcPath(cx, cy, r, start, end, inner?)` writes the path of an arc or a
ring segment (shares of a turn from the top), as the pie chart uses.

## In Solid and React

Make the SVG in `setup` and place its node with `<StageNode node={logo.node} />`, or keep the
`SvgImage` from `loadSvg(stage, source)` and set `src={logo.src(w, h)}` on a `<view>` (pass the
size it is drawn at).
