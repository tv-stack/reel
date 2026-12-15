# Text in reel

- A text node is a node with `text`. Its box starts at `x, y`; its height is its lines'
  height unless you set `h`. `lineHeight` is in **pixels** (`lineHeight: 1.1` squashes the lines
  into a sliver; write `Math.round(fontSize * 1.1)`); unset, it is 1.2 x `fontSize`.
- `\n` in `text` starts a new line (with `wrap: true`, or a `maxLines` above 1).
- **With a `w` and no `wrap`, a text stays on one line.** Too long, it is cut with "…" and
  `reel check` reports `text-overflow` (a still prints `reel: warning: ...`). With
  `textOverflow: "error"` on the composition, a render fails instead.
- **`wrap: true`** wraps at `w`, up to `maxLines` (0: no limit). The lines push the box down:
  leave room below, or the next text is covered (`text-overlap`).
- **Fit before you place**: `stage.fit(node)` returns `{ lines, width, height, naturalWidth,
  truncated, overflowsHeight, fits }` right after the node is made. Shrink a title until it fits,
  then place what is below from its height:

  ```ts
  const title = stage.node({ name: "title", x: 192, y: 300, w: 1536, text, fontSize: 140, fontWeight: 800, color: "#fff" });
  while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
  const below = 300 + stage.fit(title).height + 32;   // y of the next line
  ```

- **A block of lines** (kicker, title, tagline, rating) beside a poster: make the nodes, then
  `stack(stage, [kicker, title, tagline, rating], { x: 768, gap: 24, centerOn: poster })` from
  `@js-stack/reel/layout`; it measures each and centers the block on the poster.
- `stage.measure(text, { fontSize, fontWeight, fontFamily, maxWidth, maxLines })` lays a string
  out without a node.
- **Fonts**: `await stage.font("Inter", "/Inter-Bold.woff2", { weight: "700" })` in `setup`,
  file in `public/`. A family that is not loaded falls back (`font-missing`). Without
  `stage.font`, text uses the browser's `sans-serif` (the default `fontFamily`; on macOS
  Helvetica, on Linux usually DejaVu Sans or Liberation Sans). Symbols and emoji (★, ✓) depend on
  that font: check them in a still, or load a font that has them.
- **TV sizes** (1080p): body text 32 px and up, never under 24; titles 80 to 160 px. Keep text
  inside x 96..1824 and y 54..1026 (90% title-safe); the templates use 192 px side margins.
- **Contrast**: light text on dark (or the reverse) at 4.5:1 or more. Over a photo, put a shade
  (`color: "#000000aa"`) or a gradient box behind the text, or give it a `shadow`.
- `textAlign: "center"` centers lines inside `w`; to center a box, set `x = (width - w) / 2`.
- **A label in a box** (a badge, a button): `centerIn(stage, label, badge)` from
  `@js-stack/reel/layout` sets the label's `x` and `y` from its measured size. Or give the box a
  row layout that centers, and make the text its child without `x`, `y` or `w`; it is centered
  both ways, whatever the font's height:

  ```ts
  const badge = stage.node({ x: 220, y: 140, w: 200, h: 80, radius: 12, color: "#f5c518",
    layout: "row", justify: "center", align: "center" });
  stage.node({ text: "8.7", fontSize: 40, color: "#111111" }, badge);
  ```
- **Slow motion is smooth as it is.** Nodes are drawn at their exact place (fractions of a pixel,
  antialiased edges), and a node that does not move from the frame before is put on whole pixels,
  so resting text is sharp. Animate with any numbers: no rounding, no tiny scale or radius to
  smooth motion.
