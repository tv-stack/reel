# Getting started

## What you need

- **Node 22.18 or later.** Compositions are TypeScript (or JavaScript); reel bundles them
  itself, with no build step and no `package.json` needed in the folder.
- **A Chromium**: `REEL_CHROME` (or `--chrome`), or Playwright's headless shell installed once
  with `npx playwright install chromium-headless-shell`. Playwright is not a dependency.

```sh
npm i -D @js-stack/reel          # or pnpm add -D, yarn add -D
```

reel's code is under the AGPL-3.0, or a commercial license for closed products
([License](license.md)). The videos you render are yours, and the files `reel init` copies are
MIT-0.

## The fast path: a template, one check, one render

Pick the template closest to the brief, change the text at the top of `scene.ts`, check, render:

| You want | Run |
| --- | --- |
| A film intro: poster, title, rating, fade out | `reel init intro --template film` (put the poster at `intro/public/poster.jpg` first; it is kept) |
| A title card | `reel init intro --template title` |
| A list of posters or products from data | `reel init list --template showcase` (edit `data.json`) |
| A trailer cut to music | `reel init promo --template trailer` |

```sh
reel check intro/scene.ts --sheet      # the problems, and 12 frames of the video in one image
reel render intro/scene.ts             # out/scene.mp4
```

`reel check --sheet` prints each problem with its code, frames, element, `file:line` and a fix,
and writes `out/scene-sheet.jpg`. Fix what it reports, run it again, then render. The first
call starts a daemon for the folder (about 0.5 s); later ones take a fraction of a second.

## Your own composition

```ts
// intro.ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";
import { stack } from "@js-stack/reel/layout";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101820",
  setup(stage) {
    const title = stage.node({ name: "title", w: 1536, text: "Hello", fontSize: 140, color: "#ffffff" });
    const bar = stage.node({ name: "bar", h: 12, w: 900, radius: 6, color: "#ff7a00" });
    // The title and the bar as one block in the middle of the picture's height.
    stack(stage, [title, bar], { x: 192, gap: 32, centerOn: { x: 0, y: 0, w: 1920, h: 1080 } });
    const black = stage.cover("#000000");
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15], [0, 1]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-900, 192]);
      bar.w = interpolate(frame, [10, 60], [0, 900], { easing: Easing.out(Easing.cubic) });
      black.alpha = interpolate(frame, [130, 149], [0, 1]);
    };
  },
});
```

- `setup` runs **once**: it makes the nodes, places them, and loads anything slow (fonts,
  images, blurs).
- The function it returns runs **for each frame** and only sets props. It depends on `frame`
  alone: no clocks, no `Math.random()` (use `random(seed)`), no state kept between frames.
- `stage.cover(color)` is drawn above everything: fade it in to fade the whole picture.
- [`@js-stack/reel/layout`](guides/layout.md) places nodes by their measured sizes: a block
  centered on a poster, a row, a label in a badge.

Images, fonts and audio go in `public/` next to the entry and are used from `/`:
`src: "/poster.jpg"`.

## Look closer

```sh
reel still intro.ts --frame 75         # one frame at full size, for a detail
reel sheet intro.ts --every 15         # another set of frames
reel studio intro.ts                   # for a person: an editor for the layers, the timing and the code
reel preview intro.ts                  # for a person: a player and a timeline that reload on save
```

`reel render` goes to the daemon too (about 0.6 s for this video once it runs); `reel stop`
stops it, and `--no-daemon` renders in a process of its own.
[Still, sheet and check](guides/loop.md) has the details.

## Agents

`reel add-skills` copies the agent skill into `.claude/skills/reel` and `.agents/skills/reel`:
the fast path above, the layout helpers, the rules, and references for text, timing, audio, the
check codes and the common mistakes. Every command takes `--json`.
