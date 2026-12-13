# AGENTS.md

`@js-stack/reel`: video as code. A video is a composition whose every frame is a pure function of
`frame`. It is drawn on the GPU with `@tv-stack/renderer` (WebGL) in headless Chromium and encoded
in the page with WebCodecs (H.264); encoded chunks stream to Node and are muxed to MP4. No frame
is ever screenshotted. Phase 0: a prototype and a benchmark (see `bench/RESULTS.md`).

## Layout

| Path | What |
| --- | --- |
| `packages/reel/src/core` | Framework-agnostic: composition, `interpolate`, `Easing`, `spring`, seeded `random` |
| `packages/reel/src/draw/stage.ts` | The stage a composition draws on: renderer nodes on a WebGL canvas |
| `packages/reel/src/browser/runtime.ts` | Page side: draws frames, encodes them with `VideoEncoder`, sends chunks out |
| `packages/reel/src/node` | CLI: bundle (rolldown, cached), static server, Playwright driver, MP4 muxer (mediabunny) |
| `packages/reel/test` | Unit tests (vitest) |
| `bench/` | The benchmark: the three scenes in reel and in the other tools, `run.mjs`, results |
| `scripts/stack.mjs` | Puts tv-stack/stack (the renderer's source) in `.stack/` at a pinned commit |

## The renderer

`@tv-stack/renderer` is not on npm yet. `pnpm install` runs `scripts/stack.mjs`, which fetches
tv-stack/stack at the commit pinned in that file into `.stack/` (gitignored); the bundler and
`tsconfig.json` read the renderer's TypeScript source from there. To use another checkout, set
`REEL_STACK_DIR=/path/to/stack`. To move to a newer renderer, change `STACK_COMMIT` and run
`pnpm stack`.

## Run

```sh
pnpm install
pnpm reel render bench/reel/scenes/title.ts -o out/title.mp4          # whole video
pnpm reel render scene.ts --sw                                         # software H.264
pnpm reel render scene.ts --hw                                         # hardware (VideoToolbox)
pnpm reel still scene.ts --frame 120 -o frame.png                      # one PNG, about 0.5 s
```

Images and fonts come from `public/` next to the entry (or `--public dir`), served at `/`.
`--chrome <binary>` or `REEL_CHROME` picks the browser; the default is Playwright's Chromium.
`--segments n` (default 2) runs n encoders at once on runs of frames; each run starts on a key
frame. `--json` prints the result and the time of each step.

## Writing a composition

```ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300, background: "#000000",
  // Runs once: build the nodes (and await anything slow, like `stage.blur`).
  setup(stage) {
    const title = stage.node({ x: 160, y: 400, text: "Hello", fontSize: 120, color: "#ffffff" });
    const poster = stage.node({ x: 1300, y: 200, w: 400, h: 600, radius: 16, src: "/poster.jpg" });
    // Returns the pose of any frame. It must depend on `frame` only.
    return (frame) => {
      title.alpha = interpolate(frame, [0, 20, 270, 299], [0, 1, 1, 0]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-800, 160]);
      poster.scale = interpolate(frame, [0, 300], [1, 1.1], { easing: Easing.out(Easing.quad) });
    };
  },
});
```

A node takes the renderer's props: `x y w h scale alpha hidden`, `color colorEnd gradient`,
`radius border shadow`, `src fit` (images), `text fontSize fontFamily fontWeight lineHeight
maxLines textAlign` (text), `layout gap padding justify align` (rows and columns), `clip`. Nest
with `stage.node(props, parent)`. `stage.blur(src, radius)` gives a blurred copy of an image.
Use `random(seed)` instead of `Math.random()`.

Two things that surprise: a parent's `alpha` multiplies into each child, which is then blended
on its own (it is not a group fade of the flattened picture: to fade a stack of layers to
black, fade a black node in on top); and text with a `w` wraps silently, so check long titles
with a still. The props' details (`shadow`, `border`, pivots) are in
`.stack/packages/renderer/src/node.ts`.

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()`, no state carried between
  frames. That is what makes stills, ranges and parallel encoding exact.
- TypeScript runs as is (Node 22.18+ strips types); no build step. Keep `erasableSyntaxOnly`
  code (no enums, no parameter properties).
- `pnpm lint` (oxlint, `.oxlintrc.json`), `pnpm typecheck` and `pnpm test` pass before a commit;
  CI runs them on every pull request.
- Comments say what the code does and why, in plain sentences.
- Other tools are named only inside `bench/` and its results.

## Bench

```sh
sh bench/fframes/build.sh        # once: builds the Rust bench binary (needs cargo, Homebrew x264)
(cd bench/remotion && npm ci) && (cd bench/revideo && npm ci)
node bench/run.mjs               # every tool and scene, 3 runs each; about 25 minutes
node bench/run.mjs --stills      # single-frame stills, cold and warm
node bench/run.mjs --tool reel --scene blur
```

Each tool's folder under `bench/` has its own dependencies. Every browser-based tool uses one
browser: `REEL_CHROME`, else Playwright's headless shell. Results go to `bench/results.json`
and the table in `bench/RESULTS.md`; rendered videos are deleted once measured.
