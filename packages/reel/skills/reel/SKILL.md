---
name: reel
description: Make, check and render videos as code with reel (@js-stack/reel). Use when asked to make a video, intro, title card, trailer, showcase or animation with reel, or to edit or debug a reel composition (a .ts/.tsx file with defineComposition, defineSolidComposition or defineReactComposition), or when a `reel` command (still, sheet, check, render, preview) fails.
---

# Making a video with reel

A reel video is a **composition**: a TypeScript file whose `setup(stage)` builds nodes once and
returns a function that poses them for any `frame`. Every frame is a pure function of its number.
reel draws it on the GPU in headless Chrome and encodes it to MP4. A folder needs no
`package.json`: the CLI resolves `import ... from "@js-stack/reel"` to its own copy.

## The loop: write, look, check, render

Work in this order. Each step is cheap; skipping one is how videos go out with cut titles.

1. **Start from a template** when one fits: `reel init <dir> --template title|showcase|trailer`
   (`reel init --list`). Change the text and data at the top of `scene.ts`.
2. **Look at frames** while you write:
   - `reel sheet scene.ts` — one image with 12 frames spread over the video, each labelled
     `#frame time`. Read it to see the whole timeline at once. `--frames 0,45,90`, `--every 30`,
     `--count 20`, `--guides` (title-safe box).
   - `reel still scene.ts --frame 120 -o out/f120.png` — one frame at full size, to read details.
   - Both go to a daemon: the first call takes about 0.5 s, then a still or a sheet of 12 frames
     under 0.1 s. `--watch` redraws on every save.
3. **Check** before you render: `reel check scene.ts` (add `--json` to parse it). It renders
   sampled frames and lists problems with a `code`, the frames, the element (`path`, and the
   `file:line` that made it), and a fix. Exit code 1 means errors. Fix every error; fix warnings
   unless they are on purpose. Codes: [reference/check-codes.md](reference/check-codes.md).
4. **Render**: `reel render scene.ts -o out/video.mp4` (about 1 s for 10 s of 1080p; it picks
   how many encoders run at once, `--concurrency N` sets it). Add `--deterministic` when the
   file must be the same bytes every time (tests, caches; software only, a little slower; on a
   machine without a GPU one group of pictures can still differ, see the README).
   For a person watching, `reel preview .` opens a studio (player, timeline, problems, a JSON
   editor) that reloads on save; an agent reads sheets and stills instead.
5. **Verify** the result: a final `reel sheet` and `reel check` pass, and the length is right:
   render prints `out/video.mp4: 300 frames in ...` (`--json`: `report.frames`, `report.width`,
   `report.height`, `report.audio`). A video is exactly its `durationInFrames`.

Every command takes `--json`. A failure prints `{ "ok": false, "error": { "code", "message",
"hint", "file", "line" } }`; go to `file:line` and follow `hint`. Error codes are in the package
README ("Error codes").

## A composition

```ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300, background: "#000000",
  async setup(stage) {
    await stage.font("Inter", "/Inter-Bold.woff2", { weight: "700" });   // files in public/
    const title = stage.node({ name: "title", x: 192, y: 420, w: 1536, text: "Hello",
      fontSize: 120, fontFamily: "Inter", fontWeight: 700, color: "#ffffff" });
    const black = stage.cover("#000000");          // fades the whole picture
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15], [0, 1]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-400, 192]);
      black.alpha = interpolate(frame, [280, 299], [0, 1]);
    };
  },
});
```

- Give nodes a `name`: `reel check` uses it in its paths. Mark a deliberate overlap with a text
  (a sticker, a frame) with `allowOverlap: true`, or check reports it.
- `scale` pivots around the node's center (`pivotX`, `pivotY` default 0.5; 0 is the left/top edge),
  any number works: 2.5 is 1.5 widths past the right edge). A parent's `x`, `y` and
  `scale` carry to its children (their `x`, `y` are in the parent's space): nest nodes to move or
  scale them as a group.
- Node props: `x y w h scale alpha hidden`, `color colorEnd gradient`, `radius border shadow`,
  `src fit` (images), `text fontSize fontFamily fontWeight lineHeight maxLines textAlign wrap`,
  `layout gap padding justify align` (rows, columns), `clip`. Nest: `stage.node(props, parent)`.
- Full API: [reference/api.md](reference/api.md).

## Rules that make a video right the first time

- **Only `frame`.** No `Math.random()` (use `random(seed)`), no `Date.now()`, no state kept
  between frames. `reel check` flags these as `nondeterministic`.
- **Text stays on one line** when it has a `w`, and is cut with "…" if too long. For more lines
  set `wrap: true` and leave room below (or an `h`). `lineHeight` is in pixels (`Math.round(fontSize * 1.2)`), never a multiplier. To fit a title, shrink it:
  `while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;`.
  Details: [reference/text.md](reference/text.md).
- **Keep text in the title-safe area**: 5% in from each edge (x 96 to 1824 is the 90% box at
  1920; the templates use x = 192 for margin). Text at least 24 px at 1080p.
- **Fade the whole picture with `stage.cover(color)`**, never with a parent's `alpha` (alpha
  multiplies into each child, which is then blended on its own: overlapping children show through).
- **Timing in frames**: `seconds(2, fps)`; `stage.sequence({ from, durationInFrames }, build)` for
  scenes; the core's `series` for shots end to end. [reference/timing.md](reference/timing.md).
- **Assets** go in `public/` next to the entry and are used as `"/name.jpg"`. A file that is not
  there is `asset-missing` (static) or `asset-failed` (rendered).
- **Audio**: `audio: [{ src: "/music.mp3", volume: 0.8, fadeIn: 1, fadeOut: 2, from: 0 }]` on
  the composition. [reference/audio.md](reference/audio.md).

## Examples

The repository's `examples/` folder has small, complete compositions that pass `reel check`:
`title-intro` (springs, a sequence, a fade to black), `poster-list` (rows from a JSON file),
`trailer-audio` (cuts on the beat of a music track), and the same intro in `react-intro` and
`solid-intro`. Start from the closest one, or from `reel init --template`.

## License

reel's code is AGPL-3.0-only (or a commercial license from tv-stack). The videos you render are
the user's, whatever they are for. The files `reel init` copies and the repository's examples
are MIT-0, so a project started from them can use any license; keep their
`SPDX-License-Identifier: MIT-0` line when you copy one.

## Common mistakes

[reference/mistakes.md](reference/mistakes.md) lists the mistakes agents made with reel and the
fix for each. Read it once before your first composition.
