# Getting started

## What you need

- **Node 22.18 or later.** Compositions are TypeScript (or JavaScript); reel bundles them
  itself, so there is no build step to set up.
- **A Chromium.** Point `REEL_CHROME` (or `--chrome`) at a Chrome or Chromium binary, or install
  Playwright's headless shell once: `npx playwright install chromium-headless-shell`. reel finds
  it in Playwright's cache. It drives the browser itself over the DevTools protocol; Playwright
  is not a dependency.

```sh
npm i -D @js-stack/reel          # or pnpm add -D, yarn add -D
npx reel --help
```

**No `package.json` needed.** The CLI bundles your entry itself and resolves
`@js-stack/reel` (and `/solid`, `/react`, `/browser`) to its own copy. A folder with nothing but
`intro.ts` renders. Install the package next to your files only for your editor's types. Solid
and React compositions also need `solid-js` or `react` installed where the CLI can find them.

## License in one paragraph

reel's code is under the AGPL-3.0, or a commercial license for closed products and services
([License](license.md)). The videos you render are yours, and the files `reel init` copies into
your project are under MIT-0, so your project stays under whatever license you choose.

## A first video

Start from a template, or write the file yourself:

```sh
npx reel init intro --template title     # scene.ts, README.md, package.json, tsconfig.json
cd intro
```

```ts
// scene.ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101820",
  setup(stage) {
    const title = stage.node({ name: "title", x: 192, y: 440, w: 1536, text: "Hello", fontSize: 140, color: "#ffffff" });
    const bar = stage.node({ name: "bar", x: 192, y: 620, h: 12, radius: 6, color: "#ff7a00" });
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

- `setup` runs **once**. It makes the nodes and loads anything slow: fonts, images, blurs.
- The function it returns runs **for each frame** and only sets props. It must depend on
  `frame` alone: no clocks, no `Math.random()` (use `random(seed)`), no state kept between
  frames.
- `stage.cover(color)` is a full-picture node drawn above everything. Fade it in to fade the
  whole picture.

## The loop

```sh
reel sheet scene.ts                    # the whole timeline: 12 labelled frames in one image
reel still scene.ts --frame 75         # one frame at full size
reel check scene.ts                    # problems, with a fix for each
reel render scene.ts -o out/intro.mp4  # last
```

The first still, sheet or check starts a daemon in the background for this folder, in about
0.5 s. It keeps the browser, the page and the bundle warm, and later calls take under 0.1 s.
`reel render` uses a running daemon but never starts one. `reel stop` stops the daemon.

For a person, `reel preview` opens the studio: a player and a timeline that reload on every save.

## Files

Images, fonts and audio go in `public/` next to the entry and are used from `/`:
`src: "/poster.jpg"`. `--public dir` picks another folder.

## Agents

`reel add-skills` copies the agent skill into `.claude/skills/reel` and `.agents/skills/reel`:
the loop, the rules, text, timing, audio, the check codes and the common mistakes. Every command
takes `--json`.
