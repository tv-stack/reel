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
| A render to check every change | Slow loop | `reel check --sheet` (problems and the whole timeline in one call); render once at the end |
| `reel sheet`, then `reel check`, then both again after the render | Twice the commands | `reel check scene.ts --sheet` after writing and after each fix; nothing after the render |
| A text block or a label placed by eye (`y: 338`, `y + 12`) | The block sits above or below the poster's middle (`off-center`), a score low in its badge | `stack(..., { centerOn: poster })`, `centerIn(stage, score, badge)` from `@js-stack/reel/layout` |
| Writing a film intro from scratch | Many turns | `reel init . --template film` (keeps `public/poster.jpg`) and edit the text at the top |
| A JSX `<text>` with a `w` but no `wrap` | It wraps (the renderer's default for JSX), `text-wrapped` | `wrap` if it should wrap, `maxLines={1}` if not |
| `lineHeight: 1.1` read as a multiplier | The text is squashed into a thin line (`line-height-small`) | It is in pixels: `lineHeight: Math.round(fontSize * 1.1)` |
| A card that scales up near a heading | At its largest it covers the heading (`text-covered`) | Leave room for the largest `scale` (it grows around its center), or move the row down |
| A sticker or frame meant to sit on a text | `text-covered` or `text-overlap` | `allowOverlap: true` on it |
| No `package.json` in the folder | Worry that `@js-stack/reel` will not resolve | It does: the CLI bundles the entry and resolves the package to its own copy |
| `--hw` with `--deterministic`, or expecting two fast renders to match byte for byte | `usage` error, or files that differ in a few bits | `--deterministic` (software only) for files that must match |
| A still looks stale after editing | The daemon kept an old page | It rebuilds on file changes; if not, `reel stop` and run again |
