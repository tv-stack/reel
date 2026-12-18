---
name: reel
description: Make, check and render videos as code with reel (@js-stack/reel). Use when asked to make a video, intro, title card, trailer, showcase or animation with reel, or to edit or debug a reel composition (a .ts/.tsx file with defineComposition, defineSolidComposition or defineReactComposition), or when a `reel` command (still, sheet, check, render, preview) fails.
---

# Making a video with reel

A reel video is a **composition**: a TypeScript file whose `setup(stage)` builds nodes once and
returns a function that poses them for any `frame`. reel draws it on the GPU in headless Chrome
and encodes an MP4. A folder needs no `package.json`: the CLI resolves `@js-stack/reel` itself.

**This page is enough for an intro, a title card, a poster or a list.** Open `reference/` only
when a problem's code or an API you need is not here.

## The fast path: three commands

1. **Start from a template** when one is close (`reel init <dir> --template <name>`; files the
   folder already has in `public/`, such as your `poster.jpg`, are kept):

   | Template | Brief |
   | --- | --- |
   | `film` | Film intro: blurred poster backdrop, poster, title block centered on it (kicker, title, meta, rating badge, certificate), fade to black. 10 s. Uses `public/poster.jpg` |
   | `title` | Title card: kicker, title, line, subtitle, fade to black. 5 s |
   | `showcase` | A list from `data.json`: cards with poster, title, meta, rating, one after another |
   | `trailer` | Product trailer cut on the beat of a music track it writes. 12 s |
   | `stats` | Numbers from `data.json`: bar, donut and line charts, parts joined by transitions. 12 s |

   Edit the constants at the top of `scene.ts` (text, colors, length). Rename the file if the
   brief names one (`mv scene.ts intro.ts`).
2. **Check and look in one call**: `reel check scene.ts --sheet`. It prints every problem (code,
   frames, element, `file:line`, fix) and writes `out/scene-sheet.jpg`: 12 labelled frames over
   the whole video, plus the first frame of each problem. Read the image. Fix every error and
   warning; an `info` is a hint. After a fix, run the same command once more.
3. **Render**: `reel render scene.ts -o out/video.mp4` (about 1 s for 10 s of 1080p). It prints
   `out/video.mp4: 300 frames in ...`: the length is exactly `durationInFrames`. Done: no sheet
   or check after the render, it drew the frames you already checked.

There is no need to `reel stop`: the daemon exits after 10 idle minutes.
`reel still scene.ts --frame 150 -o out/f150.png` shows one frame at full size, for a detail
the sheet's tiles are too small for. Every command takes `--json` (`{ ok, ... }`, or
`{ ok: false, error: { code, message, hint, file, line } }`). The first call starts a daemon
(about 0.4 s); later ones take 0.1 to 0.5 s, and a render about 0.6 s for 10 s of 1080p. For a
small file of graphics and text, add `--content detail` (about a third of the size). Other
files: `-o out/video.webm` (VP9; transparent where the background is, e.g. `"#00000000"`),
`-o out/video.gif` (`--fps 15 --scale 0.5`), `-o out/frames/` (one PNG per frame);
`--quality low|medium|high|max` sets the bitrate or a GIF's colors.

## Writing a composition

```ts
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import { centerIn, row, stack } from "@js-stack/reel/layout";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: seconds(10, 30), background: "#07090d",
  async setup(stage) {
    const backdrop = stage.node({ name: "backdrop", w: 1920, h: 1080, src: await stage.blur("/poster.jpg", 40), fit: "cover" });
    stage.node({ name: "shade", w: 1920, h: 1080, color: "#07090de6" });
    const poster = stage.node({ name: "poster", x: 192, y: 180, w: 480, h: 720, src: "/poster.jpg", fit: "cover", radius: 12 });
    const title = stage.node({ name: "title", w: 960, text: "The Last Lighthouse", fontSize: 120, fontWeight: 800, color: "#ffffff" });
    while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;   // one line that fits
    const meta = stage.node({ name: "meta", text: "2026 · Drama · 2 h 14", fontSize: 40, color: "#c9ced8" });
    // A rating row: a badge with its score centered in it, then "/ 10".
    const rating = stage.node({ name: "rating" });
    const badge = stage.node({ name: "badge", w: 132, h: 76, radius: 12, color: "#e0b25a" }, rating);
    const score = stage.node({ name: "score", text: "8.7", fontSize: 52, fontWeight: 800, color: "#07090d" }, rating);
    const outOf = stage.node({ name: "out of", text: "/ 10", fontSize: 40, color: "#ffffff" }, rating);
    row(stage, [badge, outOf], { gap: 24 });          // side by side, middles in line
    centerIn(stage, score, badge);                     // the label in the middle of its box
    stack(stage, [title, meta, rating], { x: 768, gap: [20, 44], centerOn: poster });  // the block on the poster's middle
    const black = stage.cover("#000000");             // fades the whole picture
    return (frame) => {
      backdrop.scale = interpolate(frame, [0, 299], [1.1, 1.2]);
      poster.alpha = interpolate(frame, [0, 20], [0, 1]);
      title.alpha = interpolate(frame, [20, 40], [0, 1]);
      meta.alpha = interpolate(frame, [35, 55], [0, 1]);
      rating.alpha = interpolate(frame, [50, 70], [0, 1]);
      poster.y = 180 + interpolate(spring({ frame, fps: 30 }), [0, 1], [60, 0]);
      black.alpha = interpolate(frame, [270, 299], [0, 1], { easing: Easing.in(Easing.quad) });
    };
  },
});
```

**Layout without guessing** (`@js-stack/reel/layout`): `stack(stage, items, { x, y, gap, centerOn,
align })` puts items in a column, `row(...)` side by side with their middles in line,
`centerIn(stage, item, box)` centers a label in a badge (or anything in any box), `boxOf(stage,
item)` gives an item's measured box. They set each item's `x` and `y` from measured text
heights; call them in `setup` after the nodes are made, then animate around those places
(`node.y = home + offset`). `reel check` reports a text block beside an image that is visibly
off its middle (`off-center`, with the pixels to move).

## Rules that make a video right the first time

- **Only `frame`.** No `Math.random()` (use `random(seed)`), no `Date.now()`, no state kept
  between frames (`nondeterministic`).
- **Text with a `w` stays on one line** and is cut with "…" when too long (`text-overflow`):
  shrink it with the `stage.fit` loop above, or `wrap: true` with room below. `lineHeight` is
  in pixels, never a multiplier. `\n` breaks a line (with `wrap`).
- **Title-safe**: text inside x 96..1824, y 54..1026 at 1080p (templates use x = 192). Text 24 px
  or more; titles 80 to 160.
- **Contrast**: light text on a dark shade over a photo (`low-contrast`). Symbols like ★ depend
  on the font: draw stars as shapes or use a number.
- **Fade the whole picture with `stage.cover(color)`**, never a parent's `alpha` (each child is
  blended on its own, so overlaps show through).
- **Assets** in `public/` next to the entry, used as `"/poster.jpg"`. `await stage.blur(src, r)`
  for a blurred backdrop, `await stage.font(family, "/Font.woff2")` for a font.
- **`scale`** pivots on the center (`pivotX`, `pivotY`); a parent's `x`, `y`, `scale`, `alpha`
  carry to its children (nest to move a group).
- **Names**: give nodes a `name`; problems use it. `allowOverlap: true` marks an intended overlap.
- **Timing**: `seconds(2, fps)`; `stage.sequence({ from, durationInFrames }, build)` for scenes
  ([reference/timing.md](reference/timing.md)); `audio: [{ src, volume, fadeIn, fadeOut }]` on the
  composition ([reference/audio.md](reference/audio.md)).

## When you need more

- All stage members and node props, Solid and React: [reference/api.md](reference/api.md).
- Text in depth (fit, measure, fonts, wrapping): [reference/text.md](reference/text.md).
- Every check code and its fix: [reference/check-codes.md](reference/check-codes.md).
- Mistakes agents made, and the fix: [reference/mistakes.md](reference/mistakes.md).
- A video clip, SVG and shapes, charts, transitions between parts (`@js-stack/reel/video`,
  `/svg`, `/charts`, `/transitions`): [reference/content.md](reference/content.md).
- For a person: `reel studio .` edits layers, timing and code in a window (it writes the same source
  files, so read a file again before you change it); `reel preview .` plays and reloads on save.
  The online studio does the same on projects kept in the browser (no server); a project there is
  the same `scene.ts` with `public/`, downloaded as a zip. A project in a public GitHub folder
  (`scene.ts` at its top, assets in `public/`) opens in either studio from its address, and can be
  listed in the gallery (vie-stack/reel-gallery). Both work on a phone or a tablet too (touch,
  bottom sheets, sharing the export), and the online one installs as a web app.
  Plain values and imported JSON are what a person can edit there: prefer them to computed ones
  for texts, places and sizes.
- Values a person should change (a title, a color, a number): put them in `props` on the
  composition and read them from `setup(stage, props)`; the studio's Inputs panel edits them, and
  `schema` from `@js-stack/reel/schema` picks the control ([reference/api.md](reference/api.md)).
- The prompt a person pastes into an AI chat to write a composition, and the studio's Ask AI panel
  sends: [reference/prompt.md](reference/prompt.md).
- Renders: `--deterministic` gives the same bytes every time (software only); `--hw` hardware.

## License

reel's code is AGPL-3.0-only (or a commercial license from vie-stack). The videos you render are
the user's. The files `reel init` copies are MIT-0; keep their `SPDX-License-Identifier: MIT-0`
line when you copy one.
