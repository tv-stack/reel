# @js-stack/reel

Video as code. A video is a composition whose every frame is a pure function of `frame`. It is
drawn on the GPU (WebGL, through `@tv-stack/renderer`) in headless Chromium, encoded in the page
with WebCodecs (H.264, and AAC or Opus for audio) and muxed to MP4. No frame is screenshotted.

Guides, the API and CLI references and examples with their videos are on the docs site (built
from `docs/` in the repository); runnable examples are in `examples/`.

- [Quick start](#quick-start)
- [The agent loop](#the-agent-loop): `check --sheet`, `sheet`, `still`, JSON errors, skills
- [Templates](#templates)
- [The studio](#the-studio-reel-studio) (`reel studio`)
- [The preview page](#the-preview-page-reel-preview) (`reel preview`)
- [The CLI](#the-cli)
- [Rendering: parallel, software or hardware](#rendering-parallel-software-or-hardware)
- [Core API](#core-api-js-stackreel) (`@js-stack/reel`)
- [The stage](#the-stage) (what `setup` gets)
- [Solid](#solid-js-stackreelsolid) (`@js-stack/reel/solid`)
- [React](#react-js-stackreelreact) (`@js-stack/reel/react`)
- [Layout](#layout-js-stackreellayout) (`@js-stack/reel/layout`)
- [Video in video](#video-in-video-js-stackreelvideo) (`@js-stack/reel/video`)
- [SVG and shapes](#svg-and-shapes-js-stackreelsvg) (`@js-stack/reel/svg`)
- [Charts](#charts-js-stackreelcharts) (`@js-stack/reel/charts`)
- [Transitions](#transitions-js-stackreeltransitions) (`@js-stack/reel/transitions`, `/solid/transitions`, `/react/transitions`)
- [In a web page](#in-a-web-page-js-stackreelbrowser) (`@js-stack/reel/browser`)
- [Error codes](#error-codes)
- [Check codes](#check-codes)
- [Rules](#rules)

## Quick start

Node 22.18 or later and a Chromium: `REEL_CHROME=/path/to/chrome`, or Playwright's
(`npx playwright install chromium-headless-shell`). In this repository, `pnpm install` sets
everything up. From npm (once it is published):

```sh
npm install --save-dev @js-stack/reel
npx reel init my-video --template title
```

```ts
// intro.ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101820",
  setup(stage) {
    const title = stage.node({ x: 160, y: 440, w: 1600, text: "Hello", fontSize: 140, color: "#ffffff" });
    const bar = stage.node({ x: 160, y: 620, h: 12, radius: 6, color: "#ff7a00" });
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15, 135, 149], [0, 1, 1, 0]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-900, 160]);
      bar.w = interpolate(frame, [10, 60], [0, 900], { easing: Easing.out(Easing.cubic) });
    };
  },
});
```

```sh
reel still intro.ts --frame 30 -o frame.png     # one frame (about 0.5 s cold, under 0.1 s warm)
reel render intro.ts -o intro.mp4               # the video
reel studio intro.ts                            # edit the layers, the timing and the code in one window
reel preview intro.ts                           # play and scrub; it reloads on every save
```

**No `package.json` needed.** The CLI bundles the entry itself and resolves `@js-stack/reel`
(and `/solid`, `/react`, `/browser`, `/layout`) to its own copy, so a folder with nothing but `intro.ts`
renders. Install the package next to the file (`npm i -D @js-stack/reel`) only for your
editor's types; Solid and React compositions also need `solid-js` or `react` where the CLI can
find them (`reel init` writes a `package.json` with them).

## The agent loop

reel is made to be driven by an agent (or a person) in a tight loop: write, look, check, render.

```sh
reel init intro --template film          # a starting point (see Templates)
reel check intro/scene.ts --sheet        # problems, and 12 frames of the whole video in one image
reel still intro/scene.ts --frame 75     # one frame at full size, for a detail
reel render intro/scene.ts               # the MP4
```

- **`reel sheet`** draws a grid of frames (12 spread evenly by default, first and last in), each
  labelled with its frame number and time, as one image: the whole timeline in one look. It goes
  to the daemon like a still: a sheet of 12 frames of a 10 s, 30 fps, 1080p composition takes
  80 to 90 ms warm (about 0.5 s cold), and a check of 61 frames 0.25 to 0.4 s (numbers:
  `bench/RESULTS.md`).
- **`reel check`** renders sampled frames and reads the source, and lists each problem with a
  stable `code`, a `severity`, the frames, the element (its `path` of names, and the `file:line`
  that made it) and a `suggestion`. It exits with 1 when there is an error. See
  [Check codes](#check-codes).
- **`reel check --sheet`** does both in one call, from the same page: the problems, and the
  sheet of the checked range with the first frame of each error and warning added
  (`sheet.problemFrames`), at `-o` (default `out/<entry>-sheet.jpg`). The sheet's flags
  (`--count`, `--every`, `--columns`, `--tile-width`, `--guides`) apply. One check with its sheet
  of a 10 s video takes 0.4 to 0.6 s warm. It is the loop the skill teaches: check with the
  sheet after writing and after each fix, then render.
- **`--json`** on every command prints the result, or `{ "ok": false, "error": { "code",
  "message", "hint", "file", "line", "column" } }`. See [Error codes](#error-codes).
- **`--watch`** (still, sheet, check) runs again whenever a file under the entry's folder or its
  public folder changes.
- **Skills.** `reel add-skills [dir]` copies the agent skill (`skills/reel/SKILL.md` and its
  references: the loop, text, timing, audio, check codes, common mistakes) into
  `.claude/skills/reel` and `.agents/skills/reel` (`--to` for other folders).

## Templates

`reel init [dir] --template <name>` writes a ready composition (`scene.ts`, its `README.md` and
anything it needs; a `package.json` and `tsconfig.json` when the folder has none). `reel init
--list` lists them. Each checks clean with `reel check`. A file the folder already has under
`public/` (your `poster.jpg`) is kept, not replaced by the template's (`kept` in `--json`).

| Template | What | |
| --- | --- | --- |
| [`film`](templates/film/README.md) | A film intro: a blurred copy of the poster behind it, the poster, a text block centered on it with `@js-stack/reel/layout` (kicker, title shrunk to fit, meta, a rating badge and a certificate), a fade to black (10 s). Uses `public/poster.jpg` (a placeholder when there is none) | ![film](templates/film/still.jpg) |
| [`title`](templates/title/README.md) | A title card: kicker, a title shrunk to fit one line, a line, a subtitle, a fade to black (5 s) | ![title](templates/title/still.jpg) |
| [`showcase`](templates/showcase/README.md) | Cards from `data.json` (poster or gradient, title, meta, rating) sliding in and lit in turn; the length follows the data | ![showcase](templates/showcase/still.jpg) |
| [`trailer`](templates/trailer/README.md) | A product trailer cut on the beat of a music track it writes (`public/music.wav`): name, features, a number, a call to action (12 s) | ![trailer](templates/trailer/still.jpg) |
| [`stats`](templates/stats/README.md) | A stats video from `data.json`: a title with an SVG logo and counters, a bar chart, a line chart and a donut, joined by a slide and a wipe (10.7 s) | ![stats](templates/stats/still.jpg) |

## The studio (`reel studio`)

```sh
reel studio scene.ts             # one composition
reel studio                      # every composition under this folder
```

A desktop editor in the browser that edits the composition's own source. It has the layers, a live
preview to drag them on, a timeline to move and trim sequences and sounds, an inspector, a code
pane, and an export dialog (MP4, WebM with alpha, animated GIF, PNG frames, still, sheet, each
with a quality preset). Assets and image or video clips on the timeline show thumbnails, and the
preview's quality (full, 1/2, 1/4) draws fewer pixels on heavy compositions while every coordinate
stays the video's. A layer animated with `interpolate` or `spring` opens on the timeline into one
row per prop with a diamond at each keyframe: drag one to move it, add or remove keyframes, edit a
value, and pick the call's easing (linear, ease in/out/in-out, a Bézier dragged on its curve, a
spring) in the inspector; each is an exact edit of the call. The caret in the code pane selects the
layer of its line. Beside the inspector, **Inputs** edits the composition's input props (live,
then **Save as defaults** writes them into `props`), **Presets** inserts a title, a lower third, a
chart, a highlight, subtitles or a transition as reel code at the playhead, and **Ask AI** builds
the standard prompt (`docs/guides/ai.md`) with the scene's code and a request, for an AI chat site
of a configurable list, and imports the answer. Plain values and values from imported JSON files are
edited in place; computed ones are read-only and say why. A drag writes the source once, when it
ends. Undo goes through edits and saved code alike. A file changed by another program is never
overwritten without asking. English and Vietnamese, dark and light. The guide, with every key, is
`docs/guides/studio.md`.

It takes the options of `reel preview` below and serves that page at `/preview`. The app is
`apps/studio` in the repository (drawn with tv-ui; `pnpm build:studio`) and `studio/` in the package.
In a checkout where it is not built, `reel studio` says so and serves the preview page.

## The preview page (`reel preview`)

```sh
reel preview scene.ts            # one composition
reel preview                     # every composition under this folder (a picker at the top)
reel preview a.ts b.tsx --open   # these two, and open the browser
```

`reel preview [entry | dir ...]` starts a local page (`http://127.0.0.1:3700/`; `--port`, `--port
0` for any free one) for people to watch a video while its code changes:

- **A player**: the composition drawn by your browser's GPU, scaled to fit, frame-exact.
- **A timeline**: click or drag to scrub; the head shows the frame and the time.
  Keys: `space` play and pause, `←` `→` one frame, `shift` + arrows one second, `home` `end`,
  `L` loop. Play keeps the video's rate and skips a frame rather than slow down.
- **A picker** when the folder (or the command) has several compositions: every file under the
  folder (four levels down, not `node_modules`, `out`, `public`) whose default export is a
  `defineComposition`, `defineSolidComposition` or `defineReactComposition`.
- **Hot reload on the same frame**: save any file of the composition (or an image in its public
  folder) and it is bundled again, loaded behind the one on screen, drawn at the current frame
  and swapped in. The header shows the time from the save to the new frame (about 60 ms for
  the title bench scene, 90 ms for the posters, 270 ms for the blurs: `bench/RESULTS.md`). A
  bundle or setup error shows over the last version that worked, with its `file:line`.
- **Data**: the JSON files the composition imports (`import data from "./data.json"`, as in the
  `showcase` template) can be edited in the side panel. Save writes the file (it must parse as
  JSON) and the preview reloads on the same frame, so a data-driven video is edited without
  touching its code.
- **Problems**: after each change, `reel check` runs in the background (in a headless browser)
  and its problems are listed in the side panel and marked on the timeline, one row per
  severity, over their frames. Click one to jump to its first frame. `--no-check` turns it off.

Both run until ctrl-c, and need no daemon. The page is in
`src/studio/` (`protocol.ts`, the types it shares with the studio app; `ui.ts`, the page; `frame.ts`, the player frame with
`inspect`, transient prop `override`, and canvas `capture`); `window.__studio` holds its state
for tests and scripts. Its server (`src/node/preview.ts` and `src/node/studio/`) also exposes
`/api/inspect` (each node's place in the source and its keyframe tracks), `/api/file`, `/api/patch`
(props, timing, layers, audio, and keyframes: `setKeyframe`, `addKeyframe`, `removeKeyframe`,
`setEasing`), `/api/assets`, and `/api/render` (MP4, WebM, GIF,
PNG frames, still and sheet exports with SSE progress and cancel). What a client of them must know:

- **Only this machine.** A request whose `Host` is not `localhost`, `127.0.0.1` or `[::1]`, or
  whose `Origin` is another website's, gets a 403 (`origin-forbidden`). Only pages of this machine
  can put the studio or its player in a frame.
- **Only the project.** Files are read and written inside the composition's folder, with symlinks
  followed first (403 `path-invalid` outside it, and in `.git`, `node_modules`, `.reel` and
  `.stack`). `/api/assets` does not list symlinks.
- **Etags.** Send the `etag` you read with a write: a file that changed or was deleted since gives a
  409 (`etag-mismatch`). A patch of a prop bound to a JSON file writes that file: its answer has
  that file's `etag` and the source's as `sourceEtag`. Send `dataEtag` (in the prop's `/api/inspect`
  entry) to check the JSON file too.
- **Limits.** A body over 10 MB (200 MB for an asset) gets a 413 (`payload-too-large`).
- **Renders.** `kind` is `video` (an `.mp4`), `webm` (a `.webm`; `alpha: false` drops
  transparency), `gif` (a `.gif`; `fps`, `scale`), `sequence` (a folder of PNG frames; `scale`),
  `still` or `sheet` (a `.png`, `.jpg` or `.webp`). `quality` (`low`, `medium`, `high`, `max`)
  sets the bitrate of an MP4 or WebM (a `bitrate` named wins), the colors of a GIF, or a JPEG or
  WebP still's quality. A wrong ending, scale, fps or preset is a 400 (`output-invalid`,
  `usage`). The file (or folder) is written beside it and moved into place when it is done, so a
  cancelled or failed render leaves the last export as it was; a sequence replaces only the
  `frame-*.png` files of its folder. Each job has a browser of its own: several run at
  once, and cancelling one does not touch the others.
- **Series.** The start of a `<Series.Sequence>` or `<TransitionSeries.Sequence>` comes from its
  series: setting its `from` gives a 422 (`unsupported`).

## The CLI

```
reel render <entry> [-o out.mp4|out.webm|out.gif|frames/] [--format mp4|webm|gif|png]
                    [--quality low|medium|high|max] [--hw | --sw] [--bitrate 8M] [--audio-bitrate 192k]
                    [--concurrency auto | N] [--deterministic] [--content detail] [--frames a:b]
                    [--scale 0.5] [--fps 15] [--alpha | --no-alpha] [--no-daemon] [--json]
reel still  <entry> [--frame N] [-o out.png|.jpg|.webp] [--quality high] [--watch] [--no-daemon] [--json]
reel sheet  <entry> [--count 12 | --every N | --frames 0,30,90 | --frames a:b] [--columns 4]
                    [--tile-width 480] [--guides] [-o sheet.jpg|.png|.webp] [--watch] [--json]
reel check  <entry> [--sheet [-o sheet.jpg]] [--step N] [--frames a:b] [--title-safe 90]
                    [--min-font-size 24] [--min-contrast 4.5] [--strict] [--watch] [--json]
reel preview [entry | dir ...] [--port 3700] [--no-check] [--open] [--public dir]
reel studio  [entry | dir ...] [--port 3700] [--no-check] [--open] [--public dir]  # the editor
reel init   [dir] [--template film|title|showcase|trailer|stats] [--list] [--force] [--json]
reel add-skills [dir] [--to .claude/skills,.agents/skills] [--json]
reel daemon         # the daemon in the foreground
reel stop           # stops this folder's daemon
```

| Option | What | Default |
| --- | --- | --- |
| `-o, --output` | Output file (check: the sheet's, and implies `--sheet`). render: `.mp4`, `.webm`, `.gif`, or a folder (no ending, or a trailing `/`) for PNG frames: see [Formats](#formats-mp4-webm-gif-png-frames) | `out/<entry>.mp4`, `out/<entry>-<N>.png`, `out/<entry>-sheet.jpg` |
| `--format` | render: `mp4`, `webm`, `gif` or `png` when `-o` does not say (it must agree with `-o`'s ending) | from `-o`, else `mp4` |
| `--quality` | render: `low`, `medium`, `high` or `max`: the bitrate from the picture's size (MP4, WebM: 0.04 to 0.26 bits per pixel per frame; `high` is about 8M at 1080p30) or a GIF's colors (32, 64, 128, 256). still: a JPEG or WebP's quality (0.6 to 1) | `--bitrate`'s default; GIF `high`; still 0.92 |
| `--scale` | render: a GIF's or PNG sequence's size, `0.05` to `1` or `5%` to `100%` | GIF: 640 px wide at most; PNG: `1` |
| `--fps` | render: a GIF's frames per second (at most the video's) | `15` |
| `--alpha`, `--no-alpha` | render: a WebM keeps or drops the picture's transparency | kept when the background has any |
| `--sw` / `--hw` | Software H.264 (OpenH264) or hardware (VideoToolbox on macOS; never deterministic): see [Rendering](#rendering-parallel-software-or-hardware) | `--sw` |
| `--bitrate` | Video bits per second (`k`, `M`); wins over `--quality` | `8M` |
| `--audio-bitrate` | Audio bits per second | `192k` |
| `--concurrency` | Runs of frames encoded at once (one encoder each), joined into one file without encoding again | `auto` (see [Rendering](#rendering-parallel-software-or-hardware)) |
| `--deterministic` | The same bytes on every run, whatever `--concurrency` (software only): each run in a fresh page | off |
| `--content` | What the encoder is tuned for: `default`, or `detail` for graphics and text (much smaller files, or sharper at the same size; see [Content](#content-default-or-detail)). Overrides the composition's `content` | the composition's, else `default` |
| `--pages`, `--segments` | Advanced, in place of `--concurrency`: pages, and encoders per page | |
| `--frames` | render, check: `a:b` renders frames `a` to `b - 1`; sheet: also a list, `0,30,90` | all |
| `--frame` | The frame of a still | `0` |
| `--count` | sheet (and check `--sheet`): frames spread evenly, first and last in | `12` |
| `--every` | sheet: one frame every N | |
| `--columns` | sheet: tiles per row | 4 (3 for up to 9 tiles) |
| `--tile-width` | sheet: tile width in pixels | `480` |
| `--guides` | sheet: draws the 90% title-safe box on each tile | off |
| `--step` | check: checks every Nth frame (and the last) | `fps / 6` (5 at 30 fps) |
| `--title-safe` | check: title-safe area, % of width and height | `90` |
| `--min-font-size` | check: smallest text, in px of a 1080-line picture | `24` |
| `--min-contrast` | check: lowest text contrast ratio (3 for text of 40 px and up) | `4.5` |
| `--strict` | check: warnings fail too | off |
| `--sheet` | check: also writes the contact sheet of the checked range (12 frames, and each error's and warning's first frame), from the same page | off |
| `--watch` | still, sheet, check: runs again on every change | off |
| `--template`, `--list`, `--force` | init: the template; list them; write into a folder with files | `title` |
| `--to` | add-skills: comma-separated skill folders | `.claude/skills,.agents/skills` |
| `--port` | preview: the studio's port (`0`: any free one) | `3700` |
| `--no-check` | preview: no `reel check` after each change | off |
| `--open` | preview: opens the studio in the default browser | off |
| `--public` | Folder served at `/` (images, fonts, audio) | `<entry dir>/public`, else `./public` |
| `--chrome` | Chrome or Chromium binary | `REEL_CHROME`, else Playwright's |
| `--no-daemon` | still, sheet, check, render: run in this process (no daemon is used or started) | off |
| `--idle` | Seconds an idle daemon waits before it exits | `600` |
| `--json` | Print the result (and the time of each step), or the error, as JSON | off |

Exit codes: `0` done; `1` failed, or `reel check` found an error (`--strict`: or a warning); `2`
bad usage.

**The daemon.** `reel still`, `reel sheet`, `reel check` and `reel render` go to a daemon for
the current folder (a Unix socket), and start one in the background the first time. The daemon
keeps the browser, the page, the GL context, the decoded images and the bundle, so a warm still
only poses, draws and encodes one frame, and a warm render skips the browser's start: on an M2
a 10 s render takes about 0.6 s through the daemon against 0.85 s in a new process. The first
command in a folder pays for starting the daemon (a render then takes some 30 to 80 ms more than
with `--no-daemon`); later ones do not. A command that a running daemon answers loads no
TypeScript and no bundler, only the plain JavaScript client. It rebuilds the bundle when a file
of the composition changes, and exits after `--idle` seconds without work (`reel stop` stops it
now). Its log is `.reel/daemon.log`. With `--no-daemon` the command runs in its own process,
which starts Chrome before it loads the rest of the CLI.

**Bundles.** The entry is bundled with rolldown into `.reel/cache/` (kept until a file changes),
with a source map: errors and check problems name the source `file:line`. A `.tsx`/`.jsx` file
that imports `@js-stack/reel/react` or `react` (or has a `@jsxImportSource` comment naming React)
is compiled with React's JSX (see [React](#react-js-stackreelreact)); any other with Solid's
compiler (see [Solid](#solid-js-stackreelsolid)); a file that names neither follows the entry.

## Rendering: parallel, software or hardware

**Parallel runs.** A render cuts the frames into runs that each start on a key frame (one every
2 s), encodes them all at once, one encoder per run, and writes the encoded frames into one MP4
in order, without encoding them again: every run is configured the same, so they share one
stream header (SPS/PPS; the render fails with `render-failed` if they did not). The output plays
everywhere an H.264 MP4 does: frame times run from 0 by one frame, and a test decodes every
frame of a joined file with the browser's own decoder.

**Fast (the default).** The runs share one browser page: their encoders take turns on its
canvas. `--concurrency N` sets the number of runs; `auto` picks three quarters of the logical
cores, at most 8, and at most one run per 2 s of video (a 10 s video gets 5 on 8 cores); from
20 s of video on, at most 4 (on 8 cores 4 encoders are as fast as 6 there, or faster, and each
encoder holds some 20 to 30 MB). Hardware: 1 (the GPU's media engine is shared: more
encoders queue on it at the same speed). This is the fastest way: one page to start, and on a
10 s 1080p video 0.8 to 1.2 s from command to MP4 on an M2 (`bench/RESULTS.md`). But encoders
that share a renderer process do not give the same bytes twice: two renders of the same frames
look the same and differ in a few bits.

**Deterministic (`--deterministic`).** The same bytes on every run, on the same machine and
browser, whatever `--concurrency`, and through the daemon or not. An OpenH264 encoder in
Chrome gives the same bytes only as the first encoder of a fresh renderer process, so the frames
are cut into fixed runs that depend on the video alone (one per 5 s or so, at most 8), each run
is encoded in a new page of its own that has never encoded, and `--concurrency` only says how
many of those pages work at once (`auto`: half the logical cores, at most 8, one per 1.5 GB of
memory, and at most one page per 5 s of video, as each page costs its own start). It is a little slower on short videos (each page sets the
composition up again) and about as fast on long ones; use it for tests, caches and CI, where a
file must not change unless its frames do. Frames never depend on how they were reached, and
images and blurs reach the GPU in a fixed order, so every page draws the same pixels.
`--deterministic` is software only: hardware encoders (`--hw`) do not promise the same bytes
twice, and the command refuses the pair. The pixels must be the same too, which a GPU gives: SwiftShader, the
rasterizer Chrome uses on machines without a GPU (most CI runners), now and then rounds a few
pixels of one frame differently from the same drawing calls, and that frame's group of pictures
(at most 2 s) then differs between runs. Compare such files frame by frame, or render on a GPU.

**Software or hardware.** Measured on an M2 (Chrome's OpenH264 against VideoToolbox, 1080p30,
`bench/RESULTS.md`):

| | Software (`--sw`, default) | Hardware (`--hw`) |
| --- | --- | --- |
| Speed | About 240 to 300 fps with one encoder, 350 to 390 fps with 4 | About 195 fps whatever the concurrency |
| Quality at the same bitrate | Lower: about 1.5 to 9 dB PSNR below hardware | Higher: the same quality at about half the bitrate |
| Size | Follows `--bitrate` | Follows `--bitrate`; above it on some scenes |
| CPU | Every core | Nearly idle |
| Deterministic | With `--deterministic` | No, never |

Use the software encoder (the default) for speed, and with `--deterministic` for files that
must be the same every time (tests, caches). Use `--hw` when quality per byte matters more than time (a file to upload
at a low bitrate), when the CPU is needed for something else, or on a machine with few cores.

### Content: default or detail

`content: "detail"` on the composition, or `--content detail` on the command line, tunes the
software encoder for graphics and text (Chrome's screen-content mode of OpenH264) instead of
camera-like motion. Measured on an M2 against a reference at 60 Mbit/s (`bench/RESULTS.md`):

| 10 s scene | `default` (8M) | `detail` (8M) | `default` at `detail`'s size |
| --- | --- | --- | --- |
| title (text, flat colors) | 3.5 MB, 55.8 dB PSNR | 1.2 MB, 49.2 dB | 1.2 MB, 45.2 dB |
| posters (images moving) | 9.8 MB, 51.1 dB | 3.4 MB, 46.1 dB | 3.3 MB, 45.7 dB |
| blur (full-screen blurred photos) | 7.9 MB, 36.9 dB | 5.3 MB, 40.5 dB | 6.1 MB, 34.4 dB |

- **Smaller files, or better ones at the same size.** On titles and moving images the file is
  about a third of the size; at the same size, `detail` is sharper, by 4 to 7 dB on text and
  blurs.
- **`--bitrate` is mostly ignored on simple scenes.** The encoder holds a quality there, not
  the bitrate: a higher `--bitrate` does not make a title larger. On busy scenes (blurs,
  photos) it still follows `--bitrate`.
- **Slower on busy scenes.** Moving images encode at the same speed, titles about 10% slower,
  full-screen blurs and photos 30 to 40% slower.
- **Deterministic as the default is.** `--deterministic` gives the same bytes with `detail`
  too (a browser test checks it).

Use `detail` for motion graphics, titles, charts and slides, where file size matters (uploads,
pages); keep `default` for videos made mostly of footage and photos.

### Formats: MP4, WebM, GIF, PNG frames

`reel render` writes what `-o` ends in:

| Output | What | Notes |
| --- | --- | --- |
| `out.mp4` | H.264 and AAC (or Opus) | Every option above: parallel runs, `--hw`, `--deterministic`, `--content` |
| `out.webm` | VP9 and Opus | Software only (`--hw` is a `usage` error). With a transparent `background` (`#rrggbbaa` below `ff`, or `"transparent"`) every frame carries its alpha as a second VP9 picture (WebM's alpha side data), which browsers play as transparency; `--no-alpha` drops it. Parallel runs as MP4 |
| `out.gif` | Animated GIF, looping | Frames picked at `--fps` (default 15) with delays that add up to the video's length, each frame its own palette (median cut; `--quality` sets 32 to 256 colors, default 128), a pixel under half opaque transparent. `--scale` (default 640 px wide at most). No sound |
| `frames/` | One PNG per frame: `frame-00000.png`, numbered by the frame | RGBA, so a transparent background stays transparent; `--scale`. Earlier `frame-*.png` files in the folder are removed first, other files stay. No sound |

The composition draws the same pixels in each: a GIF or PNG sequence is drawn frame by frame in
one page and read back as pixels (never a screenshot). With a transparent background the canvas
keeps its alpha channel; an opaque one draws exactly as before.

**Environment.** `REEL_CHROME` (browser binary), `REEL_DEBUG=1` (print the page's console).

## Core API (`@js-stack/reel`)

Framework-agnostic, and small (under 2 kB gzipped; `pnpm size` checks it): it imports neither the
renderer nor Solid nor the muxer.

### `defineComposition(composition)`

Checks a composition and returns it.

| Field | What |
| --- | --- |
| `width`, `height` | Even positive integers |
| `fps` | Frames per second (> 0) |
| `durationInFrames` | Positive integer |
| `background?` | `#rrggbb`, `#rrggbbaa` or `0xRRGGBBAA` (alpha below `ff`, or `"transparent"`: transparent in a WebM, a GIF and PNG frames). Default black |
| `audio?` | `AudioTrack[]`, mixed into the video's soundtrack |
| `textOverflow?` | `"warn"` (default) or `"error"`: what a text that does not fit does to a render |
| `content?` | `"default"` or `"detail"`: what the H.264 encoder is tuned for (see [Content](#content-default-or-detail)); `--content` overrides it |
| `props?` | Input props: an object of strings, numbers and booleans that `setup` gets as its second argument (a Solid or React `component` as its props). The studio edits them live and saves them back |
| `schema?` | How the studio edits each prop (optional; see [Input props](#input-props-js-stackreelschema)) |
| `setup(stage, props)` | Runs once (may be async): builds nodes, loads images and fonts, and returns a `Draw`, `(frame) => void`, that poses the scene for any frame. May return nothing when sequences pose everything |

Types: `Composition<Ctx>`, `CompositionConfig` (every field but `setup`), `Draw`, `VideoContent`,
`InputProps`, `PropField`, `PropsSchema`.

### Input props (`@js-stack/reel/schema`)

```ts
import { defineComposition } from "@js-stack/reel";
import { color, image, number, select, text } from "@js-stack/reel/schema";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150,
  props: { title: "Hello", size: 120, accent: "#5fa1f3", mood: "calm", poster: "/poster.jpg" },
  schema: {
    title: text({ label: "Title" }), size: number({ min: 40, max: 200, step: 2 }),
    accent: color(), mood: select(["calm", "bold"]), poster: image(),
  },
  setup(stage, props) { /* props.title, props.size, ... */ },
});
```

A field is a plain object (`{ type: "number", min, max, step }`, `text` with `multiline`,
`color`, `boolean`, `select` with `options`, `image`, each with an optional `label`); the builders
only make them, in their own entry, so the core stays as small. A prop without a field is edited by
the type of its value (a `#rrggbb` string as a color, a path to an image as an image). The entry also
has `propFields(defaults, schema)`, `coerceProp(field, value)` and `inputProps(composition,
overrides)`, which the studio uses to list, check and apply the values.

### `interpolate(input, inputRange, outputRange, options?)`

Maps `input` piece by piece: `interpolate(frame, [0, 30, 60], [0, 1, 0])`. The input range must
increase; both ranges have the same length (2 or more). Options (`InterpolateOptions`):
`easing` (applied inside each piece), `extrapolateLeft` and `extrapolateRight`
(`Extrapolate`: `"clamp"` (default), `"extend"` or `"identity"`).

### `Easing`

`EasingFunction` is `(t: number) => number` on [0, 1]. `Easing.linear`, `quad`, `cubic`, `sin`,
`exp`, `circle`, `back(s = 1.70158)`, `bezier(x1, y1, x2, y2)` (CSS cubic-bezier), `ease` (CSS
`ease`), and the operators `in(e)`, `out(e)` and `inOut(e)`: `Easing.out(Easing.cubic)`.

### `spring({ frame, fps, config?, from?, to?, delay? })`

A damped spring released from `from` (0) toward `to` (1), in closed form: any frame costs the
same and gives the same value. `config` (`SpringConfig`): `mass` (1), `stiffness` (100),
`damping` (10). `delay` holds `from` for that many frames. Types: `SpringOptions`,
`SpringConfig`.

### `random(seed)`, `createRandom(seed)`

`random(seed)` is a number in [0, 1) that depends only on `seed` (a string or number).
`createRandom(seed)` returns a seeded generator. Use them, never `Math.random()`.

### `sequence(timing?)`, `series(items, start?)`

Pure timing arithmetic, for code that is not on the stage (the stage and Solid have their own
sequences, below).

- `sequence({ from = 0, durationInFrames = Infinity })` returns a `Sequence`: `from`,
  `durationInFrames`, `end` (the frame after the last), `contains(frame)`, `local(frame)` (0 at
  `from`) and `progress(frame)` (0 at the first frame, 1 at the last, clamped).
- `series([{ durationInFrames, offset? }, ...], start = 0)` returns one `Sequence` per item, each
  starting where the previous one ends plus its `offset` (negative overlaps, for a cross-fade).

Types: `Sequence`, `SequenceTiming`, `SeriesItem`.

### `seconds(s, fps)`

Seconds to frames, rounded: `seconds(2, 30)` is 60.

### Audio: `AudioTrack`, `audioGain(t, length, track)`

```ts
audio: [
  { src: "/music.mp3", volume: 0.6, fadeIn: 1, fadeOut: 2 },
  { src: "/whoosh.wav", from: 45, trimStart: 0.2, duration: 0.8 },
],
```

| Field | What | Default |
| --- | --- | --- |
| `src` | URL of the file (from `public/`): anything the browser decodes (MP3, AAC, WAV, Ogg) | required |
| `from` | Frame where the track starts | `0` |
| `trimStart` | Seconds cut from the start of the file | `0` |
| `duration` | Seconds played after `trimStart` | to the end of the file or video |
| `volume` | Gain (1 is the file as is) | `1` |
| `fadeIn`, `fadeOut` | Seconds of fade from and to silence | `0` |

The tracks are mixed at 48 kHz stereo and encoded as AAC (Opus where AAC is missing) into the
MP4's second track. A video without `audio` has no audio track. `audioGain` gives a track's gain
at `t` seconds into it (the mix uses the same ramps).

### Types from the renderer

`Node` and `NodeProps`: a node of the scene and its props (see the stage).

## The stage

`setup(stage)` gets a `Stage`:

| Member | What |
| --- | --- |
| `node(props?, parent?)` | Makes a node under `parent` (default the stage's root) and returns it |
| `sequence({ from?, durationInFrames? }, build)` | A run of frames with its own scene (below); returns its group node |
| `cover(color?)` | A full-size node kept above every other node, at alpha 0 (default color: the background) |
| `measure(text, style?)` | Lays a text out (sync): its lines and size. `MeasureStyle`: `fontSize`, `fontFamily`, `fontWeight`, `lineHeight`, `maxLines`, `maxWidth` |
| `fit(node)` | How a text node's text fits its box now (`TextFit`) |
| `ready(promise)` | Work the first frame waits for; returns the promise |
| `adopt(root)` | Registers nodes made outside `node()` (by a JSX adapter): their texts are checked like the stage's own (`name` and `wrap` read from the node). The Solid and React adapters call it |
| `font(family, src, descriptors?)` | Loads a font face before the first frame |
| `image(src)` | Loads and decodes an image before the first frame; resolves `{ width, height }` |
| `blur(src, radius)` | A blurred copy of an image (made once), as a URL for `src` |
| `variableBlur(src, maxRadius, props?, parent?)` | An image whose blur radius can change per frame (below): resolves a `VariableBlur`, `{ node, radius, maxRadius, levels }` |
| `config`, `renderer`, `root` | The composition's config, the renderer, and the node new nodes go under |
| `offset`, `durationInFrames` | Frames from the video's start to this stage's frame 0 (a sequence's `from`), and how long its timeline lasts |
| `onFrame(fn, late?)` | Calls `fn(frame)` (this stage's frame) after every pose of a frame in which the stage shows, before the draw (not during setup's sweep); `late` ones run after the others. For extensions that follow the timeline themselves |
| `source(prefix, load)` | Serves the images whose `src` starts with `prefix` from `load(url)` (a bitmap or image data) instead of the network; the same URL must give the same pixels |
| `audio(track)` | Adds an audio track (`from` on this stage's timeline; `playbackRate`, `loop`, `loopLength` too) |
| `fail(failure)`, `annotate(node, meta)` | Records a failure (`asset-failed`) and tells `reel check` more about a node (a video's end, a transition part) |

**Node props** (`StageNodeProps`, the renderer's `NodeProps` plus `wrap`, `name` and
`allowOverlap`; `name` labels the node in `reel check`'s problems, and `allowOverlap: true` says
the node and everything in it may overlap texts on purpose, so `text-overlap` and `text-covered`
are not reported for it): `x y w h scale alpha
hidden`; `color colorEnd gradient` (`"vertical"` or `"horizontal"`); `radius border shadow`;
`src fit` (images); `text fontSize fontFamily fontWeight lineHeight maxLines textAlign wrap`
(text; `lineHeight` is in pixels, 1.2 x `fontSize` when unset, and `\n` starts a new line);
`layout gap padding justify align` (rows and columns); `clip`. A gradient goes from `color`
(top, or left) to `colorEnd`. A node's type is `Node` (exported by `@js-stack/reel`). Set any
of them on the node in the `Draw` function. Their details are in the renderer's `src/node.ts`.

**Text.** A text with a `w` stays on one line unless `wrap: true` (then it wraps at `w`, up to
`maxLines`). A text that does not fit (cut with an ellipsis, or taller than its `h`) is reported
once per node: a warning on stderr by default, a failed render with
`textOverflow: "error"`. `stage.fit(node)` tells you before: `{ lines, width, height,
naturalWidth, truncated, overflowsHeight, fits }`.

**Alpha.** A parent's `alpha` multiplies into each child, and each child is then blended on its
own: it is not a fade of the flattened group (overlapping children show through each other). To
fade the whole picture to a color, fade in `stage.cover(color)`:

```ts
const black = stage.cover("#000000");
return (frame) => { black.alpha = interpolate(frame, [270, 299], [0, 1]); };
```

**Sequences.** `stage.sequence(timing, build)` calls `build(scope, sequence)` once with a stage
whose nodes go in a group shown only during the run. `build` returns how to pose them for the
**local** frame (0 at `from`). Sequences nest; a nested `from` counts on its parent's local
frame.

```ts
stage.sequence({ from: 60, durationInFrames: 90 }, (s) => {
  const caption = s.node({ x: 160, y: 900, text: "Second act", fontSize: 64, color: "#fff" });
  return (local) => { caption.alpha = interpolate(local, [0, 10, 80, 89], [0, 1, 1, 0]); };
});
```

**Loading.** Every image a node shows, every `font`, `image` and `blur`, and anything passed to
`ready` is loaded before the first frame is drawn. A failed image fails the render with its URL.
`image` and `blur` resolve in the order they were called (whatever order their work ends in), and
images reach the GPU in the order nodes ask for them, so a frame draws the same in every browser
process. `blur` is computed in JavaScript (integer box blurs that match a Gaussian), not with a
GPU filter, for the same reason. Under the CLI, a blur of a file in `public/` is made once and
shared by every page of a render and every reload of the studio (until the file changes).

```ts
async setup(stage) {
  await stage.font("Inter", "/Inter-Bold.woff2", { weight: "700" });
  const bg = await stage.blur("/photo.jpg", 24);
  stage.node({ w: 1920, h: 1080, src: bg });
  ...
}
```

**Variable blur.** `stage.blur` blurs once at setup, so its radius is fixed. `variableBlur` makes
blurred copies at setup, at 0 and at radii that double up to `maxRadius` (32 gives 0, 2, 4, 8,
16, 32), and cross-fades the two around the radius you set: any radius costs two image draws.

```ts
const bg = await stage.variableBlur("/photo.jpg", 32, { w: 1920, h: 1080, fit: "cover" });
return (frame) => { bg.radius = interpolate(frame, [0, 60], [32, 0]); };   // comes into focus
```

## Solid (`@js-stack/reel/solid`)

Write the scene as Solid 2 JSX of the renderer's `<view>` and `<text>` elements. Install the
optional peers `solid-js`, `@solidjs/universal` and `@solidjs/compiler`. The CLI compiles a
`.tsx`/`.jsx` entry with Solid's compiler. For TypeScript, set `"jsx": "preserve"` and
`"jsxImportSource": "@js-stack/reel/solid"`. The core never imports this subpath.

```tsx
import { interpolate, spring } from "@js-stack/reel";
import { defineSolidComposition, Sequence, Series, useCurrentFrame, useVideoConfig } from "@js-stack/reel/solid";

function Title(props: { text: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <text x={interpolate(spring({ frame: frame(), fps }), [0, 1], [-600, 80])} y={120}
          fontSize={64} color="#ffffff">{props.text}</text>
  );
}

export default defineSolidComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 90,
  component: () => (
    <>
      <Series>
        <Series.Sequence durationInFrames={45}><Title text="First" /></Series.Sequence>
        <Series.Sequence durationInFrames={45}><Title text="Second" /></Series.Sequence>
      </Series>
      <Sequence from={60}><view x={500} y={40} w={80} h={80} radius={40} color="#00ccff" /></Sequence>
    </>
  ),
});
```

| Export | What |
| --- | --- |
| `defineSolidComposition({ ...config, component, setup? })` | A composition drawn by `component`. `setup(stage)` (optional, may be async) runs first: load fonts, make blurs |
| `useCurrentFrame()` | The frame as a signal: 0 at the start of the video, or of the enclosing `<Sequence>` |
| `useVideoConfig()` | The composition's `CompositionConfig` |
| `useStage()` | The `Stage` (to `measure`, `blur`, `ready`) |
| `<Sequence from? durationInFrames?>` | Shows its children during its run; inside it, the frame counts from 0. Children stay mounted (hidden outside the run), so their images load before the first frame. `from` and `durationInFrames` are read once |
| `<Series>`, `<Series.Sequence durationInFrames offset?>` | Parts one after the other; a negative `offset` overlaps the previous part |
| `<Loop durationInFrames>` | Plays its children's first `durationInFrames` frames over and over |
| `<Freeze frame>` | Holds its children on one frame |
| `useProgress()` | 0 at the first frame of the current sequence (or the video), 1 at its last, as a signal |
| `useFade({ fadeIn?, fadeOut? })` | An alpha that fades in over the first `fadeIn` frames of the current sequence and out over its last `fadeOut`, as a signal |
| `<StageNode node>` | Places a node made on the stage in `setup` (a chart, a clip, an SVG) at this place in the tree |
| `ElementProps` | The props of `<view>` and `<text>`: the renderer's node props, `wrap` and `name` |

Each frame sets the frame signal and flushes, so everything updates synchronously before the
frame is drawn. Keep the rule: what you draw depends on the frame only.

**Texts in JSX** are checked like the stage's (the adapter calls `stage.adopt`): a text cut with
an ellipsis warns, and `reel check` reports them. A JSX `<text>` with a `w` wraps (the renderer's
default), and `reel check` reports `text-wrapped` unless it has `wrap`: set `wrap` on a text that
should wrap, or `maxLines={1}` on one that should not. `name` labels a node in the problems.

## React (`@js-stack/reel/react`)

The same as the Solid adapter, written in React 19: the same elements, the same components and
hooks, the same frames (a test draws the same pixels with both). Install the optional peers
`react` and `react-reconciler`. The CLI compiles a `.tsx`/`.jsx` entry that imports
`@js-stack/reel/react` (or `react`) with React's JSX. For TypeScript, set `"jsx": "react-jsx"`
and `"jsxImportSource": "@js-stack/reel/react"` (or put `/** @jsxImportSource @js-stack/reel/react */`
at the top of the file): it types `<view>` and `<text>` as the renderer's nodes. The core never
imports this subpath.

```tsx
/** @jsxImportSource @js-stack/reel/react */
import { interpolate, spring } from "@js-stack/reel";
import { defineReactComposition, Sequence, Series, useCurrentFrame, useVideoConfig } from "@js-stack/reel/react";

function Title(props: { text: string }) {
  const frame = useCurrentFrame();            // a number
  const { fps } = useVideoConfig();
  return (
    <text x={interpolate(spring({ frame, fps }), [0, 1], [-600, 80])} y={120}
          fontSize={64} color="#ffffff">{props.text}</text>
  );
}

export default defineReactComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 90,
  component: () => (
    <>
      <Series>
        <Series.Sequence durationInFrames={45}><Title text="First" /></Series.Sequence>
        <Series.Sequence durationInFrames={45}><Title text="Second" /></Series.Sequence>
      </Series>
      <Sequence from={60}><view x={500} y={40} w={80} h={80} radius={40} color="#00ccff" /></Sequence>
    </>
  ),
});
```

| Export | What |
| --- | --- |
| `defineReactComposition({ ...config, component, setup? })` | A composition drawn by `component`. `setup(stage)` (optional, may be async) runs first |
| `useCurrentFrame()` | The frame, a number: 0 at the start of the video, or of the enclosing `<Sequence>` |
| `useVideoConfig()`, `useStage()` | The composition's `CompositionConfig`; the `Stage` |
| `<Sequence from? durationInFrames?>` | Shows its children during its run; inside it, the frame counts from 0. Children stay mounted (hidden outside the run) |
| `<Series>`, `<Series.Sequence durationInFrames offset?>` | Parts one after the other; a negative `offset` overlaps the previous part. `<Series>` takes only `<Series.Sequence>` children |
| `<Loop durationInFrames>`, `<Freeze frame>` | Repeats its children's first frames; holds them on one frame |
| `useProgress()`, `useFade({ fadeIn?, fadeOut? })` | 0 to 1 through the current sequence; an alpha that fades in and out (numbers) |
| `<StageNode node>` | Places a node made on the stage in `setup` (a chart, a clip, an SVG) at this place in the tree |
| `ElementProps` | The props of `<view>` and `<text>` |

Every frame renders the tree again with the new frame and commits it synchronously (a reconciler
of its own, whose instances are the renderer's nodes) before the frame is drawn. Strings and
numbers go only inside `<text>`. Effects (`useEffect`) run after the commit and must not change
what a frame shows: compute everything from the frame while rendering.

## Layout (`@js-stack/reel/layout`)

Places nodes by their measured sizes, so nothing is aligned by eye: a text block centered on a
poster, a rating row with its parts' middles in line, a label in the middle of its badge. Each
function sets the items' `x` and `y` and returns their boxes. Texts are measured with the
stage's own layout (one line, or wrapped at `w` with `wrap`), so the boxes are the ones
`reel check` judges. It draws nothing and imports no renderer (about 1 kB gzip).

```ts
import { centerIn, row, stack } from "@js-stack/reel/layout";

// in setup, after the nodes are made:
row(stage, [badge, outOf, certificateBox], { gap: 24 });      // side by side, middles in line
centerIn(stage, score, badge);                                // the score in the middle of its badge
stack(stage, [kicker, title, meta, rating], { x: 768, gap: [16, 20, 44], centerOn: poster });
const homes = [kicker, title, meta, rating].map((n) => n.y);  // animate around these: n.y = home + offset
```

| Function | What |
| --- | --- |
| `stack(stage, items, options?)` | Items in a column, one under the other; returns `{ x, y, w, h, items }` (the block's box and each item's) |
| `row(stage, items, options?)` | Items side by side; their middles in line unless `align` says otherwise |
| `centerIn(stage, item, box, { axis? })` | The item in the middle of `box` (a box or a node): `axis` `"x"`, `"y"` or `"both"` (default). When `box` is the item's parent node, the item is centered inside it |
| `boxOf(stage, item)` | The item's box in its parent's space: a text's laid-out lines, a box by its `w` and `h`, a group without a size by the union of its children |

Options of `stack` and `row` (`StackOptions`):

| Option | What | Default |
| --- | --- | --- |
| `gap` | Pixels between one item and the next; a list gives each gap in turn (the last repeats) | `0` |
| `x`, `y` | The block's left and top edges | centered on `centerOn`, else the first item's |
| `centerOn` | A box `{ x, y, w, h }` or a node to center the block on; with `x` given only the height is centered (a column beside a poster), with `y` only the width | none |
| `align` | `"start"`, `"center"` or `"end"`: how items line up across the block | `"start"` (stack), `"center"` (row) |

- **Items** are nodes (plain TypeScript) or props objects (`ItemProps`: `x y w h text fontSize
  fontFamily fontWeight lineHeight maxLines wrap`). In Solid and React, get the stage with
  `useStage()`, place props objects, and pass the returned boxes' numbers to the elements:

  ```tsx
  const stage = useStage();
  const [title, tagline] = stack(
    stage,
    [{ text: "Night Train", fontSize: 40 }, { text: "One ticket. No return.", fontSize: 20 }],
    { x: 260, gap: 12, centerOn: { x: 60, y: 60, w: 160, h: 240 } },
  ).items;                                       // the boxes, in the order passed
  return <text x={title.x} y={title.y} fontSize={40} color="#ffffff">Night Train</text>;   // and the tagline
  ```

- **Groups.** A node made with no size (`stage.node({ name: "rating" })`) with children placed
  by `row` measures as the union of its children: a row goes into a stack as one item.
- **Coordinates** are in the items' parent space: lay out siblings together. `scale` is left out
  (a node scales around its center, so its middle stays put).
- **Frames.** The helpers only compute numbers in `setup` (or a component); a frame still
  depends on `frame` alone, and `--deterministic` renders are unchanged.

## Video in video (`@js-stack/reel/video`)

A video file played inside the video: each frame shows the clip's picture at the matching time,
and its sound joins the soundtrack.

```ts
import { video } from "@js-stack/reel/video";

const clip = await video(stage, "/clip.mp4", {
  from: 30, trimStart: 2, duration: 4, playbackRate: 1, loop: false, volume: 0.8, fadeOut: 0.5,
  x: 960, y: 200, w: 768, h: 432, radius: 24, fit: "cover",
});
return (frame) => { clip.node.alpha = interpolate(frame, [30, 45], [0, 1]); };
```

| Export | What |
| --- | --- |
| `video(stage, src, props?, parent?)` | Loads the clip and makes an image node that follows the stage's timeline by itself: hidden before `from`, then each frame's picture (looped, or held on its last picture). Resolves a `VideoNode`: the clip and its `node` |
| `loadVideo(stage, src, timing?)` | Loads the clip only: `clip.at(n)` is the image URL of the picture `n` frames after its start, for a node's `src` (in a pose or in JSX) |
| `VideoTiming` | `from` (frame, default 0), `trimStart` and `duration` (seconds of the file), `playbackRate` (1), `loop` (false), `volume` (1), `muted` (false), `fadeIn`, `fadeOut` (seconds of the sound) |
| `VideoClip` | `src`, `width`, `height`, `fileDuration` (s), `durationInFrames` (Infinity when looped), `hasAudio`, `time(n)` (seconds into the file), `at(n)` |

The file is demuxed with mediabunny and decoded with WebCodecs in software; each picture is
converted to RGBA on the CPU. So a frame shows the same pixels however it is reached (stills,
sheets, parallel runs, `--deterministic` renders keep their identical bytes). A frame shows the
last picture of the file that starts at or before `trimStart + (frame - from) / fps *
playbackRate`. The sound (when the file has one, unless `muted` or `volume: 0`) plays at the same
speed and stops at the end of the stage's timeline (a sequence's end). Any file the browser
decodes works (MP4/H.264, WebM/VP9, AV1...); one it cannot decode is an `asset-failed` with the
codec. Rotation metadata is not applied. `reel check` reports `video-ended` for a clip's node
still shown after its last picture.

## SVG and shapes (`@js-stack/reel/svg`)

```ts
import { circle, line, path, svg } from "@js-stack/reel/svg";

const logo = await svg(stage, "/logo.svg", { x: 200, y: 200, w: 240, h: 240 });   // or markup
const ring = circle(stage, { cx: 320, cy: 320, r: 160, stroke: "#9ea7ff", strokeWidth: 10 });
const wave = path(stage, { x: 0, y: 700, w: 1920, h: 160, d: "M0 80 C ...", stroke: "#fc0" });
return (frame) => { logo.node.scale = 1 + frame / 300; ring.progress = frame / 40; };
```

| Export | What |
| --- | --- |
| `svg(stage, source, props?, parent?)` | An SVG (markup starting with `<`, or a file's URL) on an image node, default its own size. Resolves `{ node, markup, width, height, src(w, h) }` |
| `loadSvg(stage, source)` | The SVG without a node: `src(w, h)` is the image URL of it rasterized at `w` x `h` |
| `path(stage, props, parent?)` | A path `d` in the node's own pixels (`x y w h` place it) |
| `circle(stage, props, parent?)` | A circle at `cx`, `cy` of radius `r` |
| `line(stage, props, parent?)` | A line from `x1`, `y1` to `x2`, `y2` |
| `ShapeStyle` | `fill`, `stroke`, `strokeWidth` (2 with a stroke), `lineCap`, `lineJoin`, `progress` (0 to 1 of the stroke drawn from its start) |
| `Shape` | `{ node, d, fill, stroke, strokeWidth, progress }`: set them in a pose and it is drawn again |
| `arcPath(cx, cy, r, start, end, inner?)` | The path of an arc, a pie slice, or with `inner` a ring segment (shares of a turn from the top) |

An SVG is rasterized at the size its node is drawn (`w`, `h`, its scale and its parents'),
rounded up to steps of 2^(1/4), so it stays sharp when it zooms and is rasterized a few times, not
every frame. A raster is at most 4096 pixels on a side; past that both sides shrink by the same
share, so the drawing keeps its shape (a chart's line stays on its dots) and is only softer. Rasterizing uses a canvas kept on the CPU: the same pixels in every process. Text in
an SVG uses system fonts (not `stage.font`); external files it references are not loaded.

## Charts (`@js-stack/reel/charts`)

```ts
import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";
import data from "./data.json";

barChart(stage, { x: 192, y: 140, w: 760, h: 400, title: "By region", data: data.regions });
lineChart(stage, { x: 192, y: 620, w: 1536, h: 380, labels: data.months, series: data.series, from: 60 });
pieChart(stage, { x: 1040, y: 140, w: 688, h: 400, data: data.devices, donut: 0.6, from: 30 });
```

| Export | What |
| --- | --- |
| `barChart(stage, props, parent?)` | Columns (or bars, `horizontal: true`) that grow one after the other, labels below (or left), values counting up; `data: { label, value, color? }[]`, `max`, `values`, `radius` |
| `lineChart(stage, props, parent?)` | Series that draw themselves left to right, dots as the line reaches them, a y axis at round steps; `labels`, `series: { label, values, color? }[]`, `min`, `max`, `gridLines` (4), `lineWidth`, `dots` |
| `pieChart(stage, props, parent?)` | Slices that sweep in clockwise from the top, a legend with each share; `data`, `donut` (hole, 0 to 0.95), `legend`, `formatShare` |
| `ChartProps` | `x y w h` (the whole chart), `title`, `from` (frame), `durationInFrames` (30), `stagger` (4), `easing`, `colors`, `textColor`, `lineColor`, `fontFamily`, `fontSize` (from the size, at least 24 px at 1080p), `format`, `name` |
| `Chart` | `{ node, texts, progress(frame, i?) }` |
| `CHART_COLORS`, `niceMax(v)`, `niceStep(range, count)` | The default palette; the round numbers the axes use |

Every bar, label, value and legend is an ordinary node named after the chart (`bar chart label
North`), so `reel check` reads every text: a label too long for its place is a `text-overflow`.
A chart follows the timeline of the stage it is made on (`from` counts from a sequence's start).

## Transitions (`@js-stack/reel/transitions`)

```ts
import { crossfade, fade, slide, transitionSeries, wipe } from "@js-stack/reel/transitions";

transitionSeries(stage, [
  { durationInFrames: 80, build: intro, transition: fade({ durationInFrames: 20 }) },
  { durationInFrames: 80, build: facts, transition: slide({ push: true }) },
  { durationInFrames: 80, build: chart, transition: wipe({ direction: "left" }) },
  { durationInFrames: 60, build: outro },
]);
```

| Export | What |
| --- | --- |
| `transitionSeries(stage, items, { from? })` | Parts one after the other, each a sequence (`build` as in `stage.sequence`), each handing over to the next with its `transition`; returns `{ parts, durationInFrames }` |
| `fade(o?)`, `crossfade(o?)`, `slide(o?)`, `wipe(o?)` | A `Transition`: `durationInFrames` (20), `easing` (ease in and out), `direction` (`slide`: `left`, from the right; `wipe`: `right`), `push` (`slide`), `color` (`fade`: black) |
| `transitionTimings(parts, start?)`, `partStyle(part, frame, w, h)`, `fadeCover(timings, frame)`, `transitionProgress(t, local)` | The pure arithmetic, shared by the stage and the JSX components |

A transition of `n` frames overlaps the two parts by `n` frames. `fade` goes out to its color and
in from it; `crossfade` fades the next part in over this one (its `alpha` multiplies into each of
its nodes: give a part a full background); `slide` moves the next part in (`push` moves this one
out); `wipe` uncovers it behind a moving edge. No zoom or scale defaults. `reel check` does not
report texts of two parts of one series against each other, and the middle of a fade is not an
`empty-frame`.

In JSX: `<TransitionSeries from?>` with `<TransitionSeries.Sequence durationInFrames transition?>`
children, from `@js-stack/reel/solid/transitions` or `@js-stack/reel/react/transitions` (they
also export `fade`, `crossfade`, `slide`, `wipe`). They give the same pixels as the stage.

**Charts, clips and SVG in JSX.** Make them in `setup` (it gets the stage) and place their nodes
with `<StageNode node={chart.node} />`, or show `clip.at(frame)` / `logo.src(w, h)` as a
`<view>`'s `src`.

## In a web page (`@js-stack/reel/browser`)

The same compositions render inside a page, with nothing leaving it:

```ts
import { mount, renderToBlob } from "@js-stack/reel/browser";
import intro from "./intro.ts";

const blob = await renderToBlob(intro, { onProgress: (p) => console.log(p) });   // an MP4
const preview = await mount(intro, document.querySelector("canvas")!);
await preview.draw(42);                                                        // show frame 42
```

- `renderToBlob(composition, options?)` resolves an MP4 `Blob` (with the audio tracks). Options
  (`BrowserRenderOptions`): `acceleration` (`"software"`, `"hardware"` or `"auto"`, default
  `"auto"`), `bitrate` (8e6), `audioBitrate` (192e3), `content` (the composition's, else
  `"default"`), `from`, `to`, `segments` (1: encoders that
  share a page do not give the same bits twice), `canvas`, `onProgress(share)`.
- `mount(composition, canvas?)` runs `setup` on a canvas and returns a `MountedStage`: the stage,
  plus `draw(frame)` (poses and draws once every image is on the GPU), `takeWarnings()`,
  `timings` and `canvas`.

It needs WebGL and WebCodecs with an H.264 encoder (current Chrome and Edge). The page's
bundler must resolve `@tv-stack/renderer` (not on npm yet: see the repository's AGENTS.md).

## Error codes

A failed command prints `reel: error [code] (file:line): message` and a hint on stderr, or with
`--json` one object on stdout: `{ "ok": false, "error": { "code", "message", "hint", "file"?,
"line"?, "column"?, "details"? } }`. `file` and `line` point at the composition's source (through
the bundle's source map) when the error comes from it. A code never changes meaning.

| Code | When | Hint |
| --- | --- | --- |
| `usage` | Unknown command or option, a bad value (exit code 2) | `reel help` |
| `entry-not-found` | The composition file does not exist | Check the path |
| `bundle-failed` | A syntax error or an import that does not resolve (`file:line` of it) | Fix the file |
| `composition-invalid` | `defineComposition` refused the config (odd size, fps, length, no setup), or a render found a `content` other than `"default"` or `"detail"` | Fix the config |
| `setup-failed` | `setup` threw (`file:line` of the throw; `details.stack`) | Fix setup |
| `pose-failed` | The function setup returned threw for a frame (the message says which) | Fix the pose |
| `asset-failed` | An image, font or audio file did not load | Put it in `public/`, use `"/name"` |
| `text-overflow` | A text did not fit, with `textOverflow: "error"` | Wrap, widen or shrink it |
| `chrome-not-found` | No browser: `REEL_CHROME`, `--chrome` or Playwright's cache | Install or point to one |
| `browser-failed` | The browser exited or lost its GL context | Run again; `reel stop` |
| `encoder-unsupported` | No H.264 encoder for this setup | `--sw`, a smaller size |
| `daemon-failed` | The daemon did not start or answer | `reel stop`, `--no-daemon`, `.reel/daemon.log` |
| `output-invalid` | An output with the wrong extension | `.mp4`; `.png`, `.jpg`, `.webp` |
| `template-not-found` | `reel init --template` with an unknown name | `reel init --list` |
| `target-not-empty` | `reel init` into a folder with files of the same names | Another folder, or `--force` |
| `render-failed` | Rendering failed in the page for another reason | `REEL_DEBUG=1` |
| `internal` | A bug in reel | Report it |

## Check codes

`reel check` prints problems in this shape (`--json`: the whole report, `{ ok, entry, frames:
{ from, to, step, checked }, summary: { errors, warnings, info }, problems, timings }`, and with
`--sheet` also `sheet: { output, frames, problemFrames }`):

```json
{
  "code": "text-overflow", "severity": "error",
  "message": "text \"THE SALT ORCHARD\" is 1210 px wide on one line, its box 1000 px: it is cut with an ellipsis",
  "suggestion": "Set wrap: true (with room below for the lines), a w of at least 1210, or a smaller fontSize.",
  "frames": [0, 299], "ranges": [[0, 299]],
  "element": { "id": 7, "path": "intro > title", "name": "title", "text": "THE SALT ORCHARD" },
  "file": "scene.ts", "line": 14, "column": 19
}
```

`frames` are the first and last frame it was seen at, `ranges` the runs of checked frames, and
`file:line` the line that made the element (`calledFrom` lists the callers when it was made in a
helper function). A text that moves or fades is judged on safe area, contrast and overlap only
where it rests; an element that covers a text is reported at every frame it does, in motion
too. A problem between two elements names the second in `other` (`text-covered`: the text,
with its own `file` and `line`).

| Code | Severity | What |
| --- | --- | --- |
| `text-overflow` | error | A text is cut with an ellipsis (too wide for one line, a word wider than its box, or more lines than `maxLines`) |
| `text-too-tall` | error | A wrapped text is taller than its `h` |
| `text-wrapped` | warning | A text wraps though `wrap` is not set (a stage text with `maxLines` above 1, or a JSX `<text>` with a `w`) |
| `text-orphan` | info | A wrapped text leaves one word alone on its last line |
| `text-overlap` | warning | Two texts at rest overlap by more than a quarter of a line (not reported when one has `allowOverlap`) |
| `text-covered` | warning (error when it hides half the text or more) | An image, a filled box or a border drawn after a text covers its letters, at rest or while it moves or scales; `element` is what covers, `other` the text. Not reported for a box over the whole picture (a scene change), for a text already under an opaque full-picture box, or with `allowOverlap` |
| `line-height-small` | warning (error under half the font size) | A text's `lineHeight` is under 0.8 x its `fontSize`: the lines are squashed (often a multiplier like `1.2` where pixels are meant) |
| `text-unsafe` | warning | A text at rest reaches outside the title-safe area (`--title-safe`, 90%) |
| `text-too-small` | warning | A text is smaller than `--min-font-size` (24 px at 1080p) |
| `low-contrast` | warning | A text at rest has less contrast than `--min-contrast` (4.5:1; 3:1 at 40 px and up) against the pixels behind it (its tenth worst); not judged while a `stage.cover` shows (a fade) |
| `font-missing` | warning | A font family that is not loaded: its texts use a fallback |
| `offscreen` | warning | An element is shown but outside the picture in every checked frame |
| `empty-frame` | warning | A run of frames shows one flat color (a run under half a second at the start or end is a fade, and so is the middle of a transition's `fade`: not reported) |
| `asset-failed` | error | An image, font, audio, video or SVG file did not load in the page (or a video the browser cannot decode) |
| `asset-missing` | error | A path like `"/name.jpg"` in the source (or a JSON file it imports) has no file in the public folder |
| `nondeterministic` | error | `Math.random()`, `Date.now()`, `new Date()` or `performance.now()` in the source |
| `off-center` | info | Two or more texts beside an image (a title block next to a poster, in one column; not a vector shape or a chart's parts) whose middle is visibly above or below the image's middle (more than 12 px and 4% of its height), lined up with neither its top nor its bottom. Judged at rest, once the block is whole; an image that slowly scales counts. `element` is the block's top text, `other` the image; the message says how many pixels to move it. Place it with `stack(..., { centerOn })` from [`@js-stack/reel/layout`](#layout-js-stackreellayout) |
| `audio-out-of-range` | warning | An audio track starts after the last frame |
| `video-ended` | warning | A clip's node (`@js-stack/reel/video`) is still shown after the clip's last picture: it holds that picture. Fade it out by then, end its sequence, `loop` it or play a longer part |
| `bundle-failed`, `composition-invalid`, `setup-failed`, `pose-failed` | error | The composition did not build or start: one problem with its `file:line` |

## License

reel's code is dual licensed: the AGPL-3.0 (version 3 only, `LICENSE`), or a commercial license
from tv-stack (`COMMERCIAL-LICENSE.md`). Copyright tv-stack.

- **The videos you render are yours.** The license covers reel's code, not its output.
- **Templates and examples are MIT-0.** The files `reel init` copies into your project, and the
  repository's `examples/`, can be changed, shipped and kept closed, with no notice to keep.
- **A commercial license** is for companies that cannot meet the AGPL (a closed product that
  ships reel, or a service on it whose source they do not publish): open an issue or a discussion
  on tv-stack/reel titled "Commercial license".

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()`, no state carried between
  frames. That is what makes stills, ranges and parallel encoders exact (a test checks that a
  frame renders the same pixels however it is reached).
- Load everything in `setup` (or through `stage.ready`); a `Draw` function only sets props.
- Check with `reel sheet` and `reel check` before rendering: a text that does not fit warns (or
  fails with `textOverflow: "error"`), and the check lists every problem it sees.
