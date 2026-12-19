# AGENTS.md

`@js-stack/reel`: video as code. A video is a composition whose every frame is a pure function of
`frame`. It is drawn on the GPU with `@js-stack/renderer` (WebGL) in headless Chromium and encoded
in the page with WebCodecs (H.264, and AAC or Opus for audio); encoded chunks stream to Node and
are muxed to MP4. No frame is ever screenshotted. Phase 1: an MVP (API, CLI with a still daemon,
audio, a Solid adapter, a browser entry). Phase 2: agent-first (`reel sheet`, `reel check`, JSON
errors with stable codes, skills, templates). Phase 3: studio and speed (`reel preview`, parallel
pages joined without re-encoding, `--hw`, the React adapter, deterministic images and blurs). Phase 4: launch readiness (fast renders by default with
`--deterministic` for identical bytes, the `text-covered` and `line-height-small` checks, the
docs site, examples, the benchmark page). Phase 5: agents faster (`reel check --sheet`, the
`@js-stack/reel/layout` helpers and the `off-center` check, the `film` template, a shorter
task-shaped skill). Studio phase 2: WebM (VP9 with alpha), GIF and PNG-sequence renders with
quality presets, asset and timeline thumbnails, the preview quality. Studio phase 3: keyframe
tracks and the easing curve editor (read from and written into `interpolate`/`spring` calls), and
the code pane's caret selecting its layer. Studio phase 4: input props (`props` and an opt-in
`schema` from `@js-stack/reel/schema`) edited live in an Inputs panel and saved into the source,
a preset library (title, lower third, chart, highlight, subtitles, transitions) inserted as reel
code, and an Ask AI panel built on one standard prompt (`src/shared/prompt.ts`). The online studio: the static build runs every feature in the browser (projects in IndexedDB or a folder, a WASM compiler, WebCodecs export), with no server. Studio on phones and tablets: a phone layout (stage on top, a compact timeline, a bottom tab bar opening panels as bottom sheets) and a tablet layout (stage left, one panel column right), touch sizes and gestures, the keyboard and safe areas, sharing exports, and an installable, offline web app. Numbers: `bench/RESULTS.md`. Full API reference:
`packages/reel/README.md`.

## Layout

| Path | What |
| --- | --- |
| `packages/reel/src/index.ts` | The core entry (`@js-stack/reel`): imports no renderer, Solid or muxer |
| `packages/reel/src/core` | Framework-agnostic: composition, `interpolate`, `Easing`, `spring`, seeded `random`, `sequence`/`series`, audio tracks |
| `packages/reel/src/draw/stage.ts` | The stage `setup` gets: nodes, sequences, covers, text checks, loads (`ready`, `font`, `image`, `blur`), and the hooks the content entries use (`source`, `onFrame`, `audio`, `annotate`, `fail`) |
| `packages/reel/src/browser/runtime.ts` | The page the CLI drives: stills, sheets, checks, video segments, audio; every call returns its value or a coded error |
| `packages/reel/src/browser/check.ts`, `sheet.ts` | The rendered half of `reel check` (text boxes, safe area, sizes, contrast from pixels, off-screen, empty frames); the contact sheet |
| `packages/reel/src/browser/encode.ts`, `audio.ts` | `VideoEncoder` on runs of frames; the audio mix (`OfflineAudioContext`) and `AudioEncoder` |
| `packages/reel/src/browser/index.ts` | `@js-stack/reel/browser`: `mount`, `renderToBlob` (MP4 in any page) |
| `packages/reel/src/schema.ts`, `src/shared/props.ts`, `src/core/props.ts` | `@js-stack/reel/schema`: the input props' field builders (`text`, `number`, `color`, `boolean`, `select`, `image`), and `propFields`, `coerceProp`, `inputProps`, `readProps` (the player's `?props=`); the types are in the core, which only passes `props` to `setup` |
| `packages/reel/src/shared/prompt.ts` | `REEL_PROMPT` and `buildPrompt`: the one standard prompt for writing a composition with an AI chat (the studio's Ask AI, `docs/guides/ai.md`, and `skills/reel/reference/prompt.md`, kept equal by a test) |
| `packages/reel/src/layout.ts` | `@js-stack/reel/layout`: `stack`, `row`, `centerIn`, `boxOf` (place nodes or props objects by measured sizes; no renderer import) |
| `packages/reel/src/solid.ts` | `@js-stack/reel/solid`: `defineSolidComposition`, `useCurrentFrame`, `Sequence`, `Series`, `StageNode` |
| `packages/reel/src/video.ts` | `@js-stack/reel/video`: `video`, `loadVideo` (a clip inside the video: mediabunny demux, WebCodecs software decode, RGBA on the CPU, its sound into the mix) |
| `packages/reel/src/svg.ts` | `@js-stack/reel/svg`: `svg`, `loadSvg` (rasterized at the drawn size on a CPU canvas), `path`, `circle`, `line`, `arcPath` |
| `packages/reel/src/charts.ts` | `@js-stack/reel/charts`: `barChart`, `lineChart`, `pieChart` (reel nodes and svg shapes, grow-in by frame) |
| `packages/reel/src/transitions.ts`, `src/solid/transitions.ts`, `src/react/transitions.ts` | `@js-stack/reel/transitions` (`transitionSeries`, `fade`, `crossfade`, `slide`, `wipe`, the pure arithmetic) and `<TransitionSeries>` for Solid and React |
| `packages/reel/src/react.ts`, `src/react/` | `@js-stack/reel/react`: `defineReactComposition` (a react-reconciler host), the same hooks and components as Solid; its JSX runtime |
| `apps/studio/` | The app `reel studio` serves, drawn with tv-ui: `src/main.tsx` (the only file that names the adapter and renderer), `src/studio.ts` (state and every action: multi-select, track lock/mute, markers, split, audio volume/mute, safe area), `src/model/` (pure logic: stage snap/resize/align, timeline, scene, props, history, tokens), `src/player/` (the hidden player frame, live texture, and Web Audio synced playback + waveform extractor), `src/ui/` (the panels; beside the inspector `Inputs.tsx`, `Presets.tsx`, `AskAI.tsx`), `src/model/presets.ts` (each preset's code), `src/model/ai.ts` (the AI sites, `aiSites` option), `scripts/presets.ts` (`pnpm studio:presets`: the presets' thumbnails in `public/presets/`, rendered by reel), `src/api/browser/` and `src/sw/` (the static build's browser backend and service worker), `src/ui/Projects.tsx` (its projects), `src/lib/github.ts` (a project pulled from a GitHub address, in both studios), `src/lib/gallery.ts` and `src/ui/Gallery.tsx` (the gallery, `vie-stack/reel-gallery` by default or `?gallery=`, and sharing to it), `src/i18n/` (English and Vietnamese), `src/model/layout.ts` (the phone and tablet layouts, the keyboard inset, the pixel ratio cap, the pinch: pure), `src/lib/device.ts` (the coarse pointer, the safe area, the on-screen keyboard, the stage that follows them), `src/ui/Mobile.tsx` (`PhoneShell`, `TabletShell`, the tab bar and panel tabs), `src/ui/LayerMenu.tsx` (the layer menu of a long press or a right click), `scripts/icons.ts` (`pnpm studio:icons`: the installed app's icons in `public/icons/`) |
| `vendor/tv-ui/` | tv-ui as a git submodule, run from source, with its own pinned renderer in `vendor/stack`. Do not edit it here: change tv-ui in its repository and move the pin |
| `packages/reel/src/studio/protocol.ts`, `ui.ts`, `frame.ts` | The shared studio protocol (`SceneSnapshot`, `StudioCommand`, `PlayerMessage`), the page of `reel preview`, and the player frame (`inspect`, transient `override`, surface `capture`, `window.__reelPlayer`) |
| `packages/reel/src/shared` | Code both sides use: codec string, `splitFrames`, `sheetFrames` |
| `packages/reel/src/node/cdp.ts` | Finds Chrome and drives it over the DevTools protocol on a pipe (no Playwright) |
| `packages/reel/src/node/session.ts`, `render.ts`, `mux.ts`, `server.ts` | Browser and pages, render and still, MP4 muxer (mediabunny), the static server |
| `packages/reel/src/node/bundle.ts` | rolldown bundle of the entry, cached in `.reel/cache`; Solid JSX compile |
| `packages/reel/src/node/formats.ts`, `gif.ts` | What a render writes (from `-o` or `--format`: mp4, webm, gif, png folder), quality presets (bitrate, GIF colors, still quality), GIF frame timing; the GIF writer (median cut per frame, LZW, no dependency) |
| `packages/reel/src/node/daemon.ts`, `client.js`, `cli.ts` | The daemon (still, sheet, check, render), its client (plain JS: the warm path loads no TypeScript), the CLI |
| `packages/reel/src/node/studio/keyframes.ts` | The studio's keyframes: reads each node's `interpolate`/`spring` tracks (frames, values, scope, offset, easing) and patches them (`setKeyframe`, `addKeyframe`, `removeKeyframe`, `setEasing`); `applyStudioPatch` sends the rest to `patch.ts` |
| `packages/reel/src/node/preview.ts`, `src/node/studio/` | `reel preview` / `reel studio`: serves the studio, hot reloads on save with self-write suppression, runs `reel check`, and exposes `/api/compositions` (list + create from template or pasted/imported code), `/api/inspect`, `/api/file`, `/api/patch` (AST source patcher; `setDefaultProps` and `insertCode` too), `/api/assets`, and `/api/render` (export with SSE progress and cancel) |
| `packages/reel/src/node/errors.js` | `ReelError` and the error codes (plain JS, like client.js); printed as text or `--json` |
| `packages/reel/src/node/check.ts`, `sourcemap.ts` | `reel check`: static checks, merging the page's problems into frame ranges, mapping stacks to `file:line` |
| `packages/reel/src/node/init.ts` | `reel init` (templates) and `reel add-skills` |
| `packages/reel/templates/` | The templates of `reel init`: `film` (poster intro, uses `public/poster.jpg`), `title`, `showcase` (data.json), `trailer` (music), `stats` (data.json: charts, transitions, SVG); each with a README and a still |
| `packages/reel/skills/reel/` | The agent skill (`SKILL.md` and `reference/`) that `reel add-skills` installs |
| `packages/reel/test` | vitest: core units, and browser tests through the CLI (skipped without a Chrome) |
| `packages/reel/scripts/size.mjs` | The size check (`pnpm size`) |
| `packages/reel/scripts/pack.mjs`, `pack-smoke.mjs` | The package as published (`pnpm pack:reel` → `packages/reel/.pack`: the CLI as JavaScript, the renderer vendored, bundled entries, declarations) and its smoke test (installs the tarball in an empty folder and renders from it) |
| `.changeset/`, `packages/reel/CHANGELOG.md`, `RELEASING.md` | Changesets, the changelog and how a release is published (`.github/workflows/release.yml`, by hand or by tag only) |
| `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/` | For contributors |
| `bench/agent/` | The agent test: `brief.md` (the brief every run gets), `run.mjs` (three fresh agents at once, each in its own folder with the docs and the skill), each run's source, `LOG.md` and a frame |
| `bench/` | The benchmark: the three scenes in reel and in the other tools, `run.mjs`, results; `encode.mjs` (parallel, hardware, quality), `preview.mjs` (reload time), `reel/scenes/long/` (60 s scenes), `content.mjs` (reel only: the video-in-video and chart scenes in `reel/scenes/content/`) |
| `docs/` | The docs site: Markdown pages, `build.mjs` (pages, API and CLI references generated from the source and README, the benchmark page from `bench/results.json`, examples; `--media` renders their videos), `overflow.ts` (no element on any page wider than the screen, 320 to 1920 px), `style.css`; output in `docs/dist` |
| `examples/` | Runnable examples, each with a README: `title-intro`, `poster-list` (data.json), `trailer-audio`, `react-intro`, `solid-intro`, `demo`, `video-in-video` (its clip rendered by `tools/clip.mjs`), `svg-shapes`, `charts` (data.json), `transitions`; generated `public/` files are ignored and made by their `tools/*.mjs` |
| `scripts/stack.mjs` | Puts vie-stack/stack (the renderer's source) in `.stack/` at a pinned commit |

## The renderer

`@js-stack/renderer` is not on npm yet. `pnpm install` runs `scripts/stack.mjs`, which fetches
vie-stack/stack at the commit pinned in that file into `.stack/` (gitignored); the bundler and
`tsconfig.json` read the renderer's TypeScript source from there. To use another checkout, set
`REEL_STACK_DIR=/path/to/stack`. To move to a newer renderer, change `STACK_COMMIT` and run
`pnpm stack`.

## Run

```sh
git submodule update --init --recursive                               # vendor/tv-ui, for the studio app
pnpm install
pnpm reel init my-video --template film                                # a starting point (film, title, showcase, trailer, stats); keeps public/ files
pnpm reel sheet bench/reel/scenes/title.ts                             # 12 labelled frames in one image (~0.09 s warm)
pnpm reel still bench/reel/scenes/title.ts --frame 120 -o frame.png    # one PNG (.jpg, .webp too)
pnpm reel check bench/reel/scenes/title.ts                             # problems with code, frames, file:line, fix
pnpm reel check bench/reel/scenes/title.ts --sheet                     # the same and the sheet (out/title-sheet.jpg) in one call
pnpm reel render bench/reel/scenes/title.ts -o out/title.mp4          # whole video (software, encoders picked from the cores)
pnpm reel render scene.ts --concurrency 1                              # one encoder
pnpm reel render scene.ts --deterministic                              # the same bytes every time (fresh pages)
pnpm reel render scene.ts --hw                                         # hardware (VideoToolbox): slower here, better quality per bit
pnpm reel render scene.ts --content detail                             # encoder tuned for graphics and text: about a third of the size
pnpm reel render scene.ts -o out/video.webm                            # VP9 + Opus; alpha when the background is transparent (--no-alpha)
pnpm reel render scene.ts -o out/video.gif --fps 15 --quality high     # animated GIF (--scale, default 640 px wide at most)
pnpm reel render scene.ts -o out/frames/ --scale 50%                   # one RGBA PNG per frame (frame-00000.png)
pnpm reel preview bench/reel/scenes                                    # a player at http://localhost:3700 (hot reload on save)
pnpm build:studio && pnpm reel studio bench/reel/scenes                # the editor (layers, timeline, inspector, code, export)
pnpm studio:dev                                                        # the editor from source on 5180, with the API of `reel studio --port 3777` (or REEL_STUDIO_URL)
pnpm studio:presets                                                    # the presets' thumbnails (apps/studio/public/presets), rendered by reel
pnpm build:studio:static                                               # the editor as a static site under /reel-studio/ (apps/studio/dist-static): no server, edits in memory
pnpm reel render scene.ts --frames 60:120                              # a range
pnpm reel still scene.ts --frame 120 --watch                           # again on every save (sheet and check too)
pnpm reel add-skills                                                   # the agent skill into .claude/skills and .agents/skills
pnpm reel stop                                                         # stop this folder's daemon
pnpm docs:check                                                        # build the docs site and check it for sideways scrolling
pnpm docs:media                                                        # the site with every example's still and video (docs/dist)
pnpm bench:reel                                                        # reel's benchmark rows: a table and bench/results.json
```

- **Stills, sheets, checks and renders go to a daemon.** The first one in a folder starts it in
  the background (about 0.4 s); later stills take under 0.1 s, a 12-frame sheet about 0.09 s, a
  check of a 10 s video 0.25 to 0.4 s and a 10 s render about 0.6 s (0.85 s with `--no-daemon`).
  It keeps the browser, page, GL context, images and bundle, and rebuilds the bundle when a
  source file changes. It exits after 600 s idle (`--idle`). A command a running daemon answers
  goes through `bin/reel.js` and `client.js` only (plain JS: no type stripping, no CLI import);
  `bin/reel.js` also starts the daemon. `--no-daemon` runs in the process, and `bin/reel.js`
  then starts Chrome (`chrome.js`, plain JS) before it imports the CLI, as the daemon does.
  Log: `.reel/daemon.log`. If a still
  looks stale or hangs, `reel stop` and retry. **After changing reel's own Node code, `reel stop`**:
  a running daemon keeps the old code (page code is rebundled on its own).
- **JSON.** Every command takes `--json`: the result with `"ok": true`, or `{ "ok": false,
  "error": { code, message, hint, file, line } }`. Codes: README "Error codes" (and
  `src/node/errors.js`); `reel check` codes: README "Check codes". Exit 2 is bad usage.
- **Browser.** `--chrome <binary>` or `REEL_CHROME`; otherwise Playwright's headless shell or
  Chromium from its cache (`npx playwright install chromium-headless-shell`).
- **Files.** Images, fonts and audio come from `public/` next to the entry (or `--public dir`),
  served at `/`. A folder needs no `package.json`: the bundler resolves `@js-stack/reel` and its
  subpaths to the CLI's own copy.
- **Encoders.** `--concurrency n|auto` runs of frames encoded at once, one encoder each, each
  run starting on a key frame (every 2 s); the runs are joined into one MP4 without
  re-encoding. By default the runs share one page (the fastest; auto: three quarters of the logical
  cores, at most 8, at most one run per 2 s of video, at most 4 from 20 s on, 1 with `--hw`), and the bytes differ a little from
  run to run: OpenH264 in Chrome gives the same bytes only as the first encoder of a fresh
  renderer process. `--deterministic` (software only) cuts fixed runs from the video's length
  alone (about one per 5 s, at most 8) and encodes each in a new page that has never encoded;
  `--concurrency` is then the pages at once. It gives the same bytes on every run, for any
  `--concurrency`, through the daemon or not (a browser test compares them). On SwiftShader
  (no GPU, as on CI) one frame's pixels can round differently now and then, so one group of
  pictures differs; the test allows that there and nothing more. Hardware
  encoding (`--hw`) is never deterministic. `--content detail` (or the composition's
  `content: "detail"`) sets the encoder's `contentHint`: OpenH264's screen-content mode, about a
  third of the size on titles, sharper at the same size, `--bitrate` mostly ignored on simple
  scenes, titles about 10% and blurs 30 to 40% slower; deterministic too (tested). `--pages`/`--segments` are for experiments.
  **Formats.** `-o` ending in `.webm` encodes VP9 (software only) and Opus; with a transparent
  `background` the stage's canvas has an alpha channel (`isTransparent` in `src/shared/color.ts`;
  an opaque background keeps the opaque canvas and the same bytes) and a second VP9 encoder encodes
  the alpha as luma, carried as WebM alpha side data. `.gif` and a folder draw frames in one page
  (`frames()` in `runtime.ts`, uploaded over HTTP as RGBA or PNG) and Node writes them (`gif.ts`,
  numbered PNGs). `--quality low|medium|high|max` sets the bitrate from the picture's size or a
  GIF's colors (`formats.ts`); `--bitrate` wins.
  The MP4 has no creation time. `--json` prints the result and the time of each step. `REEL_DEBUG=1`
  prints the page's console. Blurs are kept in `.reel/cache/blur` (by file, size, modification
  time and radius), so the next command does not blur again.
- **Studio.** `reel studio [paths]` serves the built app of `apps/studio` (`apps/studio/dist`, or
  `studio/` in the package), and the preview page when it is not built. Its preview is a hidden
  player frame on the composition's own port: each frame comes over `postMessage` as a transferred
  `ImageBitmap` and is drawn as a live texture, so dialogs show above it. An edit is shown with
  `override`, then written once with its etags (`etag`, `dataEtag`); a 409 asks the user. Its look: monochrome, square corners everywhere (every radius token 0, tabs as `pill`), 1px borders on every control (`borderWidth: 1`: the pointer recolors a border or tints a fill, keyboard focus turns it the blue `ring`), panels split by 1px `frame` lines,
  thumbnails of assets and image/video clips (`src/lib/thumbnails.ts`; `Studio.assetUrl` resolves
  public files from the player's folder, so the static demo shows them too), a preview quality
  (Full, 1/2, 1/4: the player page reads `?scale=` and draws at that renderer ratio; coordinates
  stay the video's), an export dialog with Video, WebM, GIF, PNG frames, Still and Sheet tabs,
  one blue accent for the selection, a dotted backdrop behind the preview (one live texture), and
  `MONO` for timecodes, numbers and code, keyframe tracks under a layer's timeline row (diamonds
  that drag, a curve editor in the inspector; `model/keyframes.ts`, `ui/Keyframes.tsx`), and the
  code pane's caret selecting the layer of its line without taking the focus (`itemAtLine`); tv-ui's tokens are in `themes`, the studio's own (`canvas`,
  `frame`, `hairline`, `accent`, `selection`, ...) in `looks`, read with `useLook()`, and the sizes, cursors, bordered field and color picker frame (`metrics`, `cursors`, `fieldStyle`, `pickerFrame`: a picker in a popover draws the frame itself, since a child with a fill covers the popover's inset border) all in `src/theme.ts`; `apps/studio/DESIGN.md` is the design system's specification. Rules of
  the app: tv-ui components only (no DOM layer), no scale on focus, colors from the theme, every
  string through `t()` in both languages, no signal written while a component is set up, and a
  theme or language switch that changes the app in place and never draws it again (tv-ui's rule 14):
  `AppFrame` takes `studioTheme` once (tv-ui's `liveTheme` over `themes[themeName()]`), `useLook()`
  and `useCodeColors()` are live the same way, and `t()` reads the language of tv-ui's `createI18n`
  (`src/i18n/index.ts`, Vietnamese loaded when chosen). So a component reads a token or a string
  where it draws it, never into a `const` at setup, and a picture it draws itself (the backdrop's
  dots, a waveform, the safe area, an easing curve) is drawn again in an effect that reads the color.
  An open dialog, its typed text and focus, the selection, the playhead, both zooms, the scroll and
  every node then stay through a switch (`test/studio-switch.test.ts`, at 1440x900 with the mouse
  and on a phone and a tablet each way up, which also finds no text in the old language and no
  color of the old theme left on the canvas; `__studioSettings` switches as the top bar does).
  Anything added follows Studio's own style exactly (`apps/studio/DESIGN.md`, "Rules") and never
  falls back to a tv-ui default where Studio differs: radius 0 (tv-ui caps round shapes at
  `radius.full`, so its pills, knobs, thumbs and dots are square too), 1px borders, hover changes
  the background with no ring (a `Focusable`'s fill goes through `style`, so the theme's hover
  reaches it; a destructive menu entry takes `destructive: true`), icons not characters, the pointer
  cursor on actions (`grab`/`grabbing` on a drag pill and a dialog's title region, from tv-ui's `pointerTarget` extension), only `metrics`, `theme.spacing` and
  `theme.typography` for sizes, no one-off literals; a gap in a tv-ui component is fixed in tv-ui.
  Compare screenshots with the existing screens (desktop and a 390x844 phone) before a PR.
  Its browser test is `packages/reel/test/studio-app.test.ts`; `pnpm test` skips it when the app is
  not built.
  **Phones and tablets.** The same build lays out by the stage's width (`formFactor`: phone under
  600, tablet to 1024, desktop above; `Shell.tsx` picks `PhoneShell`, `TabletShell` or the desktop
  panes) and sizes for a finger where `(pointer: coarse)` matches (`TOUCH` in `theme.ts`: a compact
  density a step above the desktop's, 32px rows, controls and icon buttons, `metrics.icon`,
  `metrics.tabBar`; a finger's target comes from tv-ui's touch reach, a tap within 12px of a control
  pressing it unless a disabled one is nearer, never from padding). A dialog's body scrolls when its
  panel would not fit the screen (`useDialogFit`'s `fits` and `layout` in `ui/Dialogs.tsx`; docked on
  touch, no eased `dialogResize`, whose cap would hide the height it measures), and the side pane
  keeps room for its tabs and its header's tools (`headerTabsRoom` in `ui/parts.tsx`). `followDevice()`
  (`lib/device.ts`) keeps the stage the window's size above the on-screen keyboard
  (`visualViewport`) and reads the safe area's insets; the canvas draws at most 2 device pixels per
  CSS pixel and the preview quality starts at 1/2 on touch and narrow screens. Swipe and inertia
  come from tv-ui's `dragScroll` and `touch` extensions, on where the device has a touch screen.
  `createPinch` and `longPress` (`ui/parts.tsx`) add two-finger zoom and pan and the layer menu.
  **Sharp when zoomed.** The preview asks the player for the part of the video it shows at the
  size it shows it times the screen's pixel ratio and the preview quality (`renderView` in
  `model/view.ts`, `studio.previewView`), once the zoom, the pan or the pixel ratio has held still
  for `VIEW_SETTLE` (120 ms, `afterSettle` from `@tv-ui/app/pixel-ratio`); meanwhile the last frame is
  stretched. The player (`src/studio/frame.ts`, command `view`) resizes its canvas with
  `@js-stack/renderer/resize` and moves the root, capped by `src/shared/view.ts` (`VIEW_MAX_PIXELS`
  3840×2160, `VIEW_MAX_SIDE` 4096; `fitView`); each captured frame carries its `view`, and the
  preview's live texture is placed from it (`screen.view`). A pan inside the part drawn (half a pane
  of room around what shows) draws nothing again. A pinch, Ctrl/Cmd+wheel and Safari's gesture events
  zoom the preview around the pointer and never the page. On touch, once zoomed in, one finger pans
  (a `pan` drag in `Preview.tsx`, unless it starts on the selected layer) and glides on (`releaseSpeed`,
  `glideStep` in `model/view.ts`); a tap selects, a double tap on no layer fits; at fit one finger
  drags layers as before. Captures for a thumbnail ask for the whole
  video first. Reel's SVGs rasterize at the renderer's `ratio` (`svg.ts`), so a zoomed view draws
  them sharp; renders and exports keep ratio 1.
  A finished export on touch waits in the export dialog for **Share** (`navigator.share` with the
  file) or **Save to device** (`lib/download.ts`). Nothing in it is a native API, so a native web
  view shell can load the same build. Its browser test is `packages/reel/test/studio-mobile.test.ts`
  (390x844, 844x390 and 820x1180 with touch events: taps beside compact controls, a Select and the close button in a dialog, a dialog's body swiped with its footer in view); `window.__studioViews` and `window.__studioTimeline`
  tell it where the preview's view, the timeline's clips and keyframes are.
  **Static studio.** `pnpm build:studio:static` (`apps/studio/scripts/static.ts`; `--base`, `--out`,
  paths, default the examples and the bench scenes) builds the app with `VITE_REEL_STATIC=1` and
  `REEL_STUDIO_BASE=/reel-studio/`, runs a `reel studio` and a headless Chrome once, and writes each
  composition's player (`players/<id>/`: its minified bundle without the source map, its public files, and a
  page that reads root paths from its own folder) and `compositions.json` (files, assets, check
  report, and each node's place in the source by its creation stack). Paths of the build machine
  are taken out. A composition with missing assets or a failing player is left out. It also builds
  the page modules once (`runtime/`: `@js-stack/reel` and its subpaths, the renderer, Solid, React,
  the studio frame and the CLI's page runtime, named in `src/shared/modules.ts`), `runtime/page.html`
  (the player page with an import map), `sw.js` (`src/sw/worker.ts`) and `shell.json` (the app
  shell's files and a version from their hash, written into `sw.js`): the worker installs and takes
  the page with nothing to download first, caches the shell once the studio has started under it
  (`keepShell` in `boot.ts`, `shell.json` kept last so a cut-short copy is finished on the next
  visit) and serves it when the network is gone, so the installed web app
  (`manifest.webmanifest`, `public/icons/`) opens offline; a new build is a new cache.
  **Browser backend** (`src/api/browser/`): the static app's `StudioApi`, so no feature forks.
  `boot.ts` registers the service worker, which adds the cross-origin isolation headers (the WASM
  compiler needs shared memory; the first visit waits, with no time limit and "Setting up the
  studio" on the splash, until the worker controls the page and reloads once, so a slow network
  never ends in the demo; `studio-static.test.ts` checks a cold visit on a slow host) and serves `project/<id>/*` by asking
  the studio window (`backend.serve`). `store.ts` keeps projects in IndexedDB (text as strings,
  `public/*` as blobs) or, with the File System Access API, in a folder; `compiler.ts` bundles a
  project with `@rolldown/browser` (`tools.ts`, loaded on the first project; Solid JSX with
  `@solidjs/compiler-wasm32-wasi`) with the page modules external, by the same options as the CLI
  (`pageInputOptions` in `src/node/bundle.ts`, `src/node/jsx.ts`); `backend.ts` runs the shared
  server code (`prepareProject`, `applyStudioPatch`, `resolveInspect`, `SourceMap`) on a virtual
  file system (`shims/`: `node:fs`, `node:path`, `node:crypto`, `rolldown/utils`, aliased in
  `vite.config.js` for the static build only); `export.ts` renders in a hidden page with the CLI's
  page runtime and muxes in memory (`createMuxer(null, ...)`, `GifWriter` with a sink), and
  `zip.ts` reads and writes zips. `src/ui/Projects.tsx` lists the projects (`studio.projects`). Its
  tests: `src/api/browser/*.test.ts` and `packages/reel/test/studio-static.test.ts` (the static
  build in Chrome on a plain host). `pnpm size` checks that the local app carries none of it and
  budgets the static app's first load and WASM. When isolation, WebAssembly threads or IndexedDB
  are missing, the app falls back to the read-only demo (`src/api/static.ts`, `studio.local` false):
  prop edits are player overrides written into the code pane's text, and writes say they need
  `reel studio`.
  **GitHub and the gallery.** `importFromGitHub` (`studio.ts`) pulls a repository, folder or
  `scene.ts` with no token (`lib/github.ts`: the REST API for the tree, the raw host for the files)
  and makes the project through the same API in both studios: `createComposition` with `files` (its
  other code and data, written before the first build; `prepareFiles` in `create.ts`) and uploads
  for `public/`. The gallery is its own repository (vie-stack/reel-gallery): entries are links with
  a thumbnail, never project code; sharing downloads the entry's two files and opens GitHub's
  upload page (a fork and a pull request), and that repository's CI checks and renders the entry.
  Their browser tests fake GitHub in the page (`test/fixtures/github-fake.ts`).
- **Preview.** `reel preview [paths]` serves a player for every composition
  it finds: timeline, keys (space, arrows, shift for 1 s, `l` loop), problems from `reel check`
  on the timeline, an editor for imported JSON files, and the studio backend APIs (`/api/inspect`,
  `/api/file`, `/api/patch`, `/api/assets`, `/api/render` with SSE progress and cancel). Its
  servers answer loopback `Host` and `Origin` only (`isLoopbackHost`, `isLoopbackOrigin` in
  `server.ts`); every path a request names goes through `resolveWorkspacePath` or
  `assertInsideRoot` (`studio/patch.ts`, symlinks followed), every body through a size limit, and
  every rebuild through `enqueueRebuild`. `test/studio-safety.test.ts` covers these. A save
  reloads on the same frame (55 to 100 ms on the bench scenes). `window.__studio` exposes its
  state to tests; `window.__reelPlayer` exposes the player handle (`inspect`, `override`,
  `capture`, `canvas`) inside the composition frame.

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

A node takes the renderer's props (and `name`, which labels it in `reel check`, and
`allowOverlap: true`, which tells `reel check` an overlap with texts is intended): `x y w h scale alpha hidden`, `color colorEnd gradient`,
`radius border shadow`, `src fit` (images), `text fontSize fontFamily fontWeight lineHeight
maxLines textAlign` (text) plus reel's `wrap`, `layout gap padding justify align` (rows and
columns), `clip`. Nest with `stage.node(props, parent)`. The props' details (`shadow`, `border`,
pivots) are in `.stack/packages/renderer/src/node.ts`.

What an agent must know:

- **The loop.** Write (from a template when one fits), then `reel check --sheet` (problems and
  the whole timeline in one call; fix its errors and warnings, run it again), `reel still` for a
  detail, and render last. The skill in
  `packages/reel/skills/reel/` says the same in more detail; keep it, the README and this file in
  step when a command or a rule changes.
- **Text.** A text with a `w` stays on one line; `wrap: true` wraps it at `w` (up to
  `maxLines`). `lineHeight` is in pixels (`line-height-small` in `reel check` catches a
  multiplier). An image or box drawn after a text that covers it, even only while it scales,
  is `text-covered`. Text that does not fit (cut with an ellipsis, or taller than its `h`) prints
  `reel: warning: ...` once per node; `textOverflow: "error"` on the composition makes it fail
  the render. `stage.fit(node)` and `stage.measure(text, style)` tell you before. Check titles
  with a still and read the warnings.
- **Layout.** `@js-stack/reel/layout`: `stack(stage, items, { x, gap, centerOn: poster })` puts
  items in a column centered on a box, `row` side by side with middles in line, `centerIn` a
  label in its badge, `boxOf` an item's measured box. Items are nodes or props objects (JSX:
  `useStage()`); each gets `x` and `y`. `off-center` in `reel check` (info) reports a text block
  beside an image visibly off its middle.
- **Alpha.** A parent's `alpha` multiplies into each child, and each child is blended on its own:
  it is not a group fade. To fade the whole picture to a color, fade in `stage.cover(color)`
  (always drawn on top).
- **Sequences.** `stage.sequence({ from, durationInFrames }, build)` shows its nodes only in its
  run, and its pose gets the local frame (0 at `from`); they nest. `sequence()`/`series()` from
  the core do the same arithmetic for your own code (`series` with a negative `offset` overlaps
  parts, for cross-fades).
- **Input props.** `props: { title: "Hello" }` on the composition reaches `setup(stage, props)`
  (a JSX component's props); `schema` from `@js-stack/reel/schema` picks the studio's control.
  Put what a person would change there.
- **Loading.** Images that nodes show, `stage.font`, `stage.image`, `stage.blur` and anything
  passed to `stage.ready(promise)` load before the first frame. A failed image fails the render
  with its URL. `stage.blur(src, radius)` blurs once at setup, so its radius cannot animate;
  `stage.variableBlur(src, maxRadius, props)` returns `{ node, radius }` whose radius can.
- **Audio.** `audio: [{ src, from (frame), trimStart, duration (s), volume, fadeIn, fadeOut }]`,
  mixed at 48 kHz stereo into an AAC track. No `audio`, no audio track.
- **Solid.** A `.tsx` entry with `defineSolidComposition({ ...config, component })` from
  `@js-stack/reel/solid`: `<view>`/`<text>` with the same props, `useCurrentFrame()` (a signal:
  call it), `<Sequence from durationInFrames>`, `<Series>` with `<Series.Sequence>`. TypeScript:
  `"jsx": "preserve"`, `"jsxImportSource": "@js-stack/reel/solid"`. Needs `solid-js`,
  `@solidjs/universal` and `@solidjs/compiler` (optional peers). Helpers: `<Loop>`, `<Freeze>`,
  `useProgress()`, `useFade()`.
- **React.** `defineReactComposition({ ...config, component })` from `@js-stack/reel/react`:
  the same elements, components and hooks (`useCurrentFrame()` returns a number). TypeScript:
  `"jsx": "react-jsx"`, `"jsxImportSource": "@js-stack/reel/react"`. Needs `react` and
  `react-reconciler` (optional peers). The bundler picks Solid or React per file from its
  imports or a `@jsxImportSource` pragma. A JSX `<text>` without `wrap` or `maxLines` whose
  text wraps is a `text-wrapped` problem in `reel check`, as on the stage.
- **In a page.** `renderToBlob(composition)` from `@js-stack/reel/browser` makes the MP4 in the
  page; `mount` previews frames.
- **Clips, SVG, charts, transitions.** Opt-in entries, each made in `setup` with the stage and
  following its timeline: `video(stage, src, { from, trimStart, duration, playbackRate, loop,
  volume, ...nodeProps })` from `@js-stack/reel/video` (frame-accurate, software decode, sound
  mixed; `reel check` says `video-ended` for a clip shown past its last picture); `svg`, `path`,
  `circle`, `line` from `@js-stack/reel/svg` (re-rasterized when scaled; `progress` draws a
  stroke); `barChart`, `lineChart`, `pieChart` from `@js-stack/reel/charts` (labels and values
  are text nodes `reel check` reads); `transitionSeries` with `fade`, `crossfade`, `slide`, `wipe`
  from `@js-stack/reel/transitions` (`<TransitionSeries>` in `/solid/transitions` and
  `/react/transitions`). In JSX, `<StageNode node>` places a node made in `setup`. They build on
  the stage's `source` (images from a function, by URL), `onFrame` and `audio`; a new kind of
  content should too, in its own entry with a size budget in `scripts/size.mjs`.

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()` (use `random(seed)`), no
  state carried between frames. That is what makes stills, ranges and parallel encoders exact; a
  browser test checks that a frame renders the same pixels however it is reached. Images are
  placed in the atlas in request order (the decoder resolves in call order, and the renderer's
  `loadAll` starts every load at once and puts every picture asked for on the atlas, hidden or no
  longer shown ones too: a place in the atlas changes how texture coordinates round), a restored
  WebGL context (the GPU process restarting, on machines without a GPU) replays the sweep so the
  pictures go back in that order, `stage.image`/`stage.blur` resolve in call order, and blurs are
  computed in JS (not a canvas filter), so every process draws the same pixels. The MP4
  has no creation time, so the same `--deterministic` render writes the same file.
- TypeScript runs as is (Node 22.18+ strips types); no build step. Keep `erasableSyntaxOnly`
  code (no enums, no parameter properties). `bin/reel.js` and `src/node/client.js` are plain JS
  on purpose: the warm still path must not load the TypeScript stripper or the bundler.
- The core entry (`src/index.ts`) never imports the renderer at runtime, Solid, mediabunny or
  `node:*`; optional features get their own subpath in `package.json` `exports`. `pnpm size`
  fails when the core or `./solid` passes its gzip budget or imports what it must not; raise a
  budget in `packages/reel/scripts/size.mjs` only for an intended change, and say so in the PR.
- Errors the user can cause are `ReelError`s with a code from `src/node/errors.js` (documented
  in the README); a new code needs a hint and a README row. A page error carries `code` and its
  stack, which the CLI maps to the source line. A new `reel check` code needs a row in the README
  and in `skills/reel/reference/check-codes.md`, and a case in `test/fixtures/problems.ts`.
- `pnpm lint` (oxlint, `.oxlintrc.json`), `pnpm typecheck`, `pnpm test` and `pnpm size` pass
  before a commit; CI runs them on every pull request. The browser tests
  (`packages/reel/test/browser.test.ts`) need a Chrome (`REEL_CHROME`, or Playwright's cache) and
  are skipped without one; CI runs them on the runner's Chrome with SwiftShader.
- Comments say what the code does and why, in plain sentences.
- Other tools are named only inside `bench/` and its results.
- **License.** reel's code is AGPL-3.0-only plus a commercial license (`LICENSE`,
  `COMMERCIAL-LICENSE.md`; copyright vie-stack). The videos it renders belong to their makers.
  Templates (`packages/reel/templates/`) and `examples/` are MIT-0 and carry an
  `SPDX-License-Identifier: MIT-0` line; a new template or example does too. Never write "MIT"
  for reel's own code.
- A change users can see adds a changeset (`pnpm changeset`). Releases follow semantic
  versioning and are published only by `.github/workflows/release.yml` (RELEASING.md); never
  run `npm publish` by hand. A new file Node loads at run time must be under `src/node` or
  `src/shared` (pack.mjs makes JavaScript of those) or plain JS; `pnpm pack:reel` and
  `pack-smoke.mjs` (both in CI) catch the rest.
- Never commit videos (`*.mp4` is ignored), `node_modules`, `.reel/` or `.stack/`.
- The docs site is built from the README, `src/node/errors.js`, the exports and
  `bench/results.json`; a change there shows on the site on its own. A new guide goes in `NAV`
  in `docs/build.mjs`. `pnpm docs:check` (in CI) fails on a broken link or on any element that
  reaches past the screen at any of its twelve widths. Every example under `examples/` must pass
  `reel check` with no problems (a browser test runs them all).

## Bench

`bench/` holds the three scenes in reel and in the tools it is measured against, each tool in its
own folder with its own dependencies, and `bench/run.mjs`, which runs them all
(`--tool`, `--scene`, `--stills`, `--table`). Setup and commands: `bench/README.md`. Results and
method: `bench/RESULTS.md`.
