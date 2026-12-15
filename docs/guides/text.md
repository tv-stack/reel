# Text

A text node is a node with `text`. Its box starts at `x, y`. Its height is the height of its
lines, unless you set `h`.

```ts
const title = stage.node({ name: "title", x: 192, y: 300, w: 1536, text: "The Salt Orchard",
  fontSize: 140, fontWeight: 800, color: "#ffffff" });
```

## One line, or wrapped

- **With a `w` and no `wrap`, a text stays on one line.** If it is too long, it is cut with "…".
  A still or render prints `reel: warning: ...` and `reel check` reports `text-overflow`. With
  `textOverflow: "error"` on the composition, the render fails instead.
- **`wrap: true`** wraps at `w`, up to `maxLines` (0: no limit). The lines push the box down, so
  leave room below it, or the next text is covered (`text-overlap`).
- `\n` starts a new line (with `wrap`, or a `maxLines` above 1).
- `textAlign: "center"` centers the lines inside `w`. To center the box, set
  `x = (width - w) / 2`.

## Moving and resting text

Text, boxes and images are drawn at their exact place, to a fraction of a pixel, with antialiased
edges, so slow motion (a title drifting 0.3 px a frame) moves by even steps. Place and animate
with any numbers; nothing needs to be rounded.

A node that does not move is put on whole pixels, so a title at rest is sharp. The rule:

- A node **rests** at frame N when its box on the screen (place and size) is the same as at frame
  N - 1. On the first frame it is shown (frame 0, or the first frame of its sequence), the frame
  compared is N + 1.
- A resting node is drawn at the nearest whole pixel; a moving one at its exact place. A text that
  stops between pixels moves to the nearest pixel (at most half a pixel) on the frame it stops.
- Both boxes come from the frame numbers only: frame N looks the same in a still, a sheet, a
  check, the studio and a render, however it is reached, and `--deterministic` renders keep the
  same bytes.

## Fit before you place

`stage.fit(node)` tells you how a text fits right after you make it:
`{ lines, width, height, naturalWidth, truncated, overflowsHeight, fits }`. Shrink a title until
it fits, then place what goes below from its real height:

```ts
while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
const below = 300 + stage.fit(title).height + 32;
```

`stage.measure(text, { fontSize, fontWeight, fontFamily, maxWidth, maxLines })` lays a string out
without a node.

## `lineHeight` is in pixels

Leave it unset for 1.2 × `fontSize`. `lineHeight: 1.1` does not mean 1.1 times the font size:
it is 1.1 px, and the lines are squashed into a sliver. Write
`lineHeight: Math.round(fontSize * 1.1)`. `reel check` reports a `lineHeight` under 0.8 ×
`fontSize` as `line-height-small`.

## Fonts

```ts
await stage.font("Inter", "/Inter-Bold.woff2", { weight: "700" });   // in setup, file in public/
```

A family that is not loaded falls back to another font, and `reel check` reports `font-missing`.
Without `stage.font`, text uses the browser's `sans-serif`. Symbols and emoji depend on that
font: check them in a still.

## Readable on a screen

- **Size**: at 1080p, body text 32 px and up (never under 24), titles 80 to 160 px
  (`text-too-small` under `--min-font-size`, 24).
- **Title-safe area**: keep text 5% in from each edge, x 96 to 1824 and y 54 to 1026 at
  1920 × 1080 (`text-unsafe`). The templates and examples use 192 px side margins.
- **Contrast**: 4.5:1 or more against what is behind the text (3:1 at 40 px and up;
  `low-contrast`). Over a photo, put a shade or a gradient box behind the text, or give it a
  `shadow`.
- **Nothing on top**: an image or a box drawn after a text must not cover it, even for a moment
  while it scales (`text-covered`). A node grows around its center, so leave room for its largest
  `scale`. Mark a deliberate overlap with `allowOverlap: true`.

## A label in a box

A badge or a button: give the box its size and a row layout that centers, and make the text its
child without `x`, `y` or `w`. The text is centered both ways, whatever the font's height.

```ts
const badge = stage.node({ x: 220, y: 140, w: 200, h: 80, radius: 12, color: "#f5c518",
  layout: "row", justify: "center", align: "center" });
stage.node({ text: "8.7", fontSize: 40, color: "#111111" }, badge);
```

A `shadow` takes `{ color, blur, spread, x, y }`: `blur` in pixels (16 by default), `spread`
grows the box before the blur, `x` and `y` move it.
