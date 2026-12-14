# AGENTS.md

`@js-stack/reel`: video as code. A video is a composition whose every frame is a pure function of
`frame`. It is drawn on the GPU with `@tv-stack/renderer` (WebGL) in headless Chromium and encoded
in the page with WebCodecs (H.264, and AAC or Opus for audio); encoded chunks stream to Node and
are muxed to MP4. No frame is ever screenshotted. Phase 1: an MVP (API, CLI with a still daemon,
audio, a Solid adapter, a browser entry). Numbers: `bench/RESULTS.md`. Full API reference:
`packages/reel/README.md`.

## Layout

| Path | What |
| --- | --- |
| `packages/reel/src/index.ts` | The core entry (`@js-stack/reel`): imports no renderer, Solid or muxer |
| `packages/reel/src/core` | Framework-agnostic: composition, `interpolate`, `Easing`, `spring`, seeded `random`, `sequence`/`series`, audio tracks |
| `packages/reel/src/draw/stage.ts` | The stage `setup` gets: nodes, sequences, covers, text checks, loads (`ready`, `font`, `image`, `blur`) |
| `packages/reel/src/browser/runtime.ts` | The page the CLI drives: stills, video segments, audio |
| `packages/reel/src/browser/encode.ts`, `audio.ts` | `VideoEncoder` on runs of frames; the audio mix (`OfflineAudioContext`) and `AudioEncoder` |
| `packages/reel/src/browser/index.ts` | `@js-stack/reel/browser`: `mount`, `renderToBlob` (MP4 in any page) |
| `packages/reel/src/solid.ts` | `@js-stack/reel/solid`: `defineSolidComposition`, `useCurrentFrame`, `Sequence`, `Series` |
| `packages/reel/src/shared` | Code both sides use: codec string, `splitFrames` |
| `packages/reel/src/node/cdp.ts` | Finds Chrome and drives it over the DevTools protocol on a pipe (no Playwright) |
| `packages/reel/src/node/session.ts`, `render.ts`, `mux.ts`, `server.ts` | Browser and pages, render and still, MP4 muxer (mediabunny), the static server |
| `packages/reel/src/node/bundle.ts` | rolldown bundle of the entry, cached in `.reel/cache`; Solid JSX compile |
| `packages/reel/src/node/daemon.ts`, `client.js`, `cli.ts` | The still daemon, its client (plain JS: the warm path loads no TypeScript), the CLI |
| `packages/reel/test` | vitest: core units, and browser tests through the CLI (skipped without a Chrome) |
| `packages/reel/scripts/size.mjs` | The size check (`pnpm size`) |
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
pnpm reel render bench/reel/scenes/title.ts -o out/title.mp4          # whole video (software, 3 encoders)
pnpm reel render scene.ts --hw                                         # hardware (VideoToolbox): slower here, lighter on CPU
pnpm reel render scene.ts --frames 60:120                              # a range
pnpm reel still scene.ts --frame 120 -o frame.png                      # one PNG (.jpg, .webp too)
pnpm reel stop                                                         # stop this folder's daemon
```

- **Stills go to a daemon.** The first `reel still` in a folder starts one in the background
  (about 0.5 s); later stills take under 0.1 s. It keeps the browser, page, GL context, images
  and bundle, and rebuilds the bundle when a source file changes. It exits after 600 s idle
  (`--idle`). `--no-daemon` renders in the process. `reel render` uses a running daemon but never
  starts one. Log: `.reel/daemon.log`. If a still looks stale or hangs, `reel stop` and retry.
- **Browser.** `--chrome <binary>` or `REEL_CHROME`; otherwise Playwright's headless shell or
  Chromium from its cache (`npx playwright install chromium-headless-shell`).
- **Files.** Images, fonts and audio come from `public/` next to the entry (or `--public dir`),
  served at `/`.
- **Encoders.** `--segments n` (default 3) encoders at once, each on a run of frames that starts
  on a key frame (every 2 s); `--pages n` (default 1) spreads the runs over pages. `--json`
  prints the result and the time of each step. `REEL_DEBUG=1` prints the page's console.

## Writing a composition

```ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300, background: "#000000",
  audio: [{ src: "/music.mp3", volume: 0.8, fadeOut: 2 }],
  // Runs once: build the nodes and await anything slow (fonts, blurs).
  async setup(stage) {
    await stage.font("Inter", "/Inter-Bold.woff2", { weight: "700" });
    const title = stage.node({ x: 160, y: 400, w: 1600, text: "Hello", fontSize: 120, fontFamily: "Inter", color: "#ffffff" });
    const poster = stage.node({ x: 1300, y: 200, w: 400, h: 600, radius: 16, src: "/poster.jpg" });
    stage.sequence({ from: 150, durationInFrames: 120 }, (s) => {
      const caption = s.node({ x: 160, y: 900, text: "Act two", fontSize: 64, color: "#ffffff" });
      return (local) => { caption.alpha = interpolate(local, [0, 10], [0, 1]); };   // local: 0 at frame 150
    });
    const black = stage.cover("#000000");
    // Returns the pose of any frame. It must depend on `frame` only.
    return (frame) => {
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-800, 160]);
      poster.scale = interpolate(frame, [0, 300], [1, 1.1], { easing: Easing.out(Easing.quad) });
      black.alpha = interpolate(frame, [270, 299], [0, 1]);
    };
  },
});
```

A node takes the renderer's props: `x y w h scale alpha hidden`, `color colorEnd gradient`,
`radius border shadow`, `src fit` (images), `text fontSize fontFamily fontWeight lineHeight
maxLines textAlign` (text) plus reel's `wrap`, `layout gap padding justify align` (rows and
columns), `clip`. Nest with `stage.node(props, parent)`. The props' details (`shadow`, `border`,
pivots) are in `.stack/packages/renderer/src/node.ts`.

What an agent must know:

- **Text.** A text with a `w` stays on one line; `wrap: true` wraps it at `w` (up to
  `maxLines`). Text that does not fit (cut with an ellipsis, or taller than its `h`) prints
  `reel: warning: ...` once per node; `textOverflow: "error"` on the composition makes it fail
  the render. `stage.fit(node)` and `stage.measure(text, style)` tell you before. Check titles
  with a still and read the warnings.
- **Alpha.** A parent's `alpha` multiplies into each child, and each child is blended on its own:
  it is not a group fade. To fade the whole picture to a color, fade in `stage.cover(color)`
  (always drawn on top).
- **Sequences.** `stage.sequence({ from, durationInFrames }, build)` shows its nodes only in its
  run, and its pose gets the local frame (0 at `from`); they nest. `sequence()`/`series()` from
  the core do the same arithmetic for your own code (`series` with a negative `offset` overlaps
  parts, for cross-fades).
- **Loading.** Images that nodes show, `stage.font`, `stage.image`, `stage.blur` and anything
  passed to `stage.ready(promise)` load before the first frame. A failed image fails the render
  with its URL. `stage.blur(src, radius)` blurs once at setup, so the radius cannot animate.
- **Audio.** `audio: [{ src, from (frame), trimStart, duration (s), volume, fadeIn, fadeOut }]`,
  mixed at 48 kHz stereo into an AAC track. No `audio`, no audio track.
- **Solid.** A `.tsx` entry with `defineSolidComposition({ ...config, component })` from
  `@js-stack/reel/solid`: `<view>`/`<text>` with the same props, `useCurrentFrame()` (a signal:
  call it), `<Sequence from durationInFrames>`, `<Series>` with `<Series.Sequence>`. TypeScript:
  `"jsx": "preserve"`, `"jsxImportSource": "@js-stack/reel/solid"`. Needs `solid-js`,
  `@solidjs/universal` and `@solidjs/compiler` (optional peers).
- **In a page.** `renderToBlob(composition)` from `@js-stack/reel/browser` makes the MP4 in the
  page; `mount` previews frames.

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()` (use `random(seed)`), no
  state carried between frames. That is what makes stills, ranges and parallel encoders exact; a
  browser test checks that a frame renders the same pixels however it is reached.
- TypeScript runs as is (Node 22.18+ strips types); no build step. Keep `erasableSyntaxOnly`
  code (no enums, no parameter properties). `bin/reel.js` and `src/node/client.js` are plain JS
  on purpose: the warm still path must not load the TypeScript stripper or the bundler.
- The core entry (`src/index.ts`) never imports the renderer at runtime, Solid, mediabunny or
  `node:*`; optional features get their own subpath in `package.json` `exports`. `pnpm size`
  fails when the core or `./solid` passes its gzip budget or imports what it must not; raise a
  budget in `packages/reel/scripts/size.mjs` only for an intended change, and say so in the PR.
- `pnpm lint` (oxlint, `.oxlintrc.json`), `pnpm typecheck`, `pnpm test` and `pnpm size` pass
  before a commit; CI runs them on every pull request. The browser tests
  (`packages/reel/test/browser.test.ts`) need a Chrome (`REEL_CHROME`, or Playwright's cache) and
  are skipped without one; CI runs them on the runner's Chrome with SwiftShader.
- Comments say what the code does and why, in plain sentences.
- Other tools are named only inside `bench/` and its results.
- Never commit videos (`*.mp4` is ignored), `node_modules`, `.reel/` or `.stack/`.

## Bench

`bench/` holds the three scenes in reel and in the tools it is measured against, each tool in its
own folder with its own dependencies, and `bench/run.mjs`, which runs them all
(`--tool`, `--scene`, `--stills`, `--table`). Setup and commands: `bench/README.md`. Results and
method: `bench/RESULTS.md`.
