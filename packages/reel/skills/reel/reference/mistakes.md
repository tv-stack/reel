# Mistakes agents made with reel, and the fix

| Mistake | What you see | Fix |
| --- | --- | --- |
| A long title with a `w` and no `wrap` | The title ends in "…" (`text-overflow`) | Shrink it until `stage.fit(node).fits`, or `wrap: true` with room below |
| A title with `wrap: true` placed without room | The second line covers the tagline (`text-overlap`) | Place the next line at `y + stage.fit(title).height + gap` |
| Fading out with a parent's `alpha` | Layers under a shade brighten as the group fades | `const black = stage.cover("#000")` and fade `black.alpha` in |
| `Math.random()` for positions | Stills and the video differ (`nondeterministic`) | `random("dot" + i)` or `createRandom(seed)` |
| Assets by relative path (`"poster.jpg"`, `"./public/x.jpg"`) | `asset-failed` | `"/poster.jpg"` with the file in `public/` |
| Text at x 20 or y 1050 | Cut by TV overscan (`text-unsafe`) | Keep text 5% in from each edge (x ≥ 96, y ≥ 54 at 1080p) |
| Grey text on a photo | Hard to read (`low-contrast`) | A shade box or gradient behind it, or a `shadow` |
| Off by one at the end | A fade that never reaches black, or a blank last frame | The last frame is `durationInFrames - 1` |
| Animating `stage.blur`'s radius | The radius is fixed at setup | `stage.variableBlur(src, maxRadius, props)` and set `.radius` per frame |
| Setting props in `setup` only for frame 0 | Later frames keep the last pose | Set every animated prop in the returned function, for every frame |
| A render to check every change | Slow loop | `reel sheet` (whole timeline) and `reel still` (detail); render once at the end |
| A JSX `<text>` with a `w` but no `wrap` | It wraps (the renderer's default for JSX), `text-wrapped` | `wrap` if it should wrap, `maxLines={1}` if not |
| `lineHeight: 1.1` read as a multiplier | The text is squashed into a thin line | It is in pixels: `lineHeight: Math.round(fontSize * 1.1)` |
| A still looks stale after editing | The daemon kept an old page | It rebuilds on file changes; if not, `reel stop` and run again |
