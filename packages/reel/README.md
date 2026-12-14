# @js-stack/reel

Video as code. A video is a composition whose every frame is a pure function of `frame`. It is
drawn on the GPU (WebGL, through `@tv-stack/renderer`) in headless Chromium, encoded in the page
with WebCodecs (H.264, and AAC or Opus for audio) and muxed to MP4. No frame is screenshotted.

- [Quick start](#quick-start)
- [The agent loop](#the-agent-loop): `sheet`, `still`, `check`, JSON errors, skills
- [Templates](#templates)
- [The CLI](#the-cli)
- [Core API](#core-api-js-stackreel) (`@js-stack/reel`)
- [The stage](#the-stage) (what `setup` gets)
- [Solid](#solid-js-stackreelsolid) (`@js-stack/reel/solid`)
- [In a web page](#in-a-web-page-js-stackreelbrowser) (`@js-stack/reel/browser`)
- [Error codes](#error-codes)
- [Check codes](#check-codes)
- [Rules](#rules)

## Quick start

Node 22.18 or later and a Chromium: `REEL_CHROME=/path/to/chrome`, or Playwright's
(`npx playwright install chromium-headless-shell`). In this repository, `pnpm install` sets
everything up.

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
```

## The agent loop

reel is made to be driven by an agent (or a person) in a tight loop: write, look, check, render.

```sh
reel init intro --template title         # a starting point (see Templates)
reel sheet intro/scene.ts                # 12 frames of the whole video in one labelled image
reel still intro/scene.ts --frame 75     # one frame at full size
reel check intro/scene.ts                # problems: code, frames, element, file:line, fix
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
--list` lists them. Each checks clean with `reel check`.

| Template | What | |
| --- | --- | --- |
| [`title`](templates/title/README.md) | A title card: kicker, a title shrunk to fit one line, a line, a subtitle, a fade to black (5 s) | ![title](templates/title/still.jpg) |
| [`showcase`](templates/showcase/README.md) | Cards from `data.json` (poster or gradient, title, meta, rating) sliding in and lit in turn; the length follows the data | ![showcase](templates/showcase/still.jpg) |
| [`trailer`](templates/trailer/README.md) | A product trailer cut on the beat of a music track it writes (`public/music.wav`): name, features, a number, a call to action (12 s) | ![trailer](templates/trailer/still.jpg) |

## The CLI

```
reel render <entry> [-o out.mp4] [--hw | --sw] [--bitrate 8M] [--audio-bitrate 192k]
                    [--segments 3] [--pages 1] [--frames a:b] [--json]
reel still  <entry> [--frame N] [-o out.png|.jpg|.webp] [--watch] [--no-daemon] [--json]
reel sheet  <entry> [--count 12 | --every N | --frames 0,30,90 | --frames a:b] [--columns 4]
                    [--tile-width 480] [--guides] [-o sheet.jpg|.png|.webp] [--watch] [--json]
reel check  <entry> [--step N] [--frames a:b] [--title-safe 90] [--min-font-size 24]
                    [--min-contrast 4.5] [--strict] [--watch] [--json]
reel init   [dir] [--template title|showcase|trailer] [--list] [--force] [--json]
reel add-skills [dir] [--to .claude/skills,.agents/skills] [--json]
reel daemon         # the daemon in the foreground
reel stop           # stops this folder's daemon
```

| Option | What | Default |
| --- | --- | --- |
| `-o, --output` | Output file | `out/<entry>.mp4`, `out/<entry>-<N>.png`, `out/<entry>-sheet.jpg` |
| `--sw` / `--hw` | Software H.264 (OpenH264) or hardware (VideoToolbox on macOS) | `--sw` (the faster) |
| `--bitrate` | Video bits per second (`k`, `M`) | `8M` |
| `--audio-bitrate` | Audio bits per second | `192k` |
| `--segments` | Encoders at once, each on its own run of frames starting on a key frame | `3` |
| `--pages` | Browser pages (renderer processes) sharing the runs | `1` |
| `--frames` | render, check: `a:b` renders frames `a` to `b - 1`; sheet: also a list, `0,30,90` | all |
| `--frame` | The frame of a still | `0` |
| `--count` | sheet: frames spread evenly, first and last in | `12` |
| `--every` | sheet: one frame every N | |
| `--columns` | sheet: tiles per row | 4 (3 for up to 9 tiles) |
| `--tile-width` | sheet: tile width in pixels | `480` |
| `--guides` | sheet: draws the 90% title-safe box on each tile | off |
| `--step` | check: checks every Nth frame (and the last) | `fps / 6` (5 at 30 fps) |
| `--title-safe` | check: title-safe area, % of width and height | `90` |
| `--min-font-size` | check: smallest text, in px of a 1080-line picture | `24` |
| `--min-contrast` | check: lowest text contrast ratio (3 for text of 40 px and up) | `4.5` |
| `--strict` | check: warnings fail too | off |
| `--watch` | still, sheet, check: runs again on every change | off |
| `--template`, `--list`, `--force` | init: the template; list them; write into a folder with files | `title` |
| `--to` | add-skills: comma-separated skill folders | `.claude/skills,.agents/skills` |
| `--public` | Folder served at `/` (images, fonts, audio) | `<entry dir>/public`, else `./public` |
| `--chrome` | Chrome or Chromium binary | `REEL_CHROME`, else Playwright's |
| `--no-daemon` | still, sheet, check: render in this process | off |
| `--idle` | Seconds an idle daemon waits before it exits | `600` |
| `--json` | Print the result (and the time of each step), or the error, as JSON | off |

Exit codes: `0` done; `1` failed, or `reel check` found an error (`--strict`: or a warning); `2`
bad usage.

**The daemon.** `reel still`, `reel sheet` and `reel check` go to a daemon for the current
folder (a Unix socket), and start one in the background the first time. The daemon keeps the
browser, the page, the GL context, the decoded images and the bundle, so a warm still only
poses, draws and encodes one frame. It rebuilds the bundle when a file of the composition
changes. `reel render` uses a running daemon too, but never starts one. Its log is
`.reel/daemon.log`.

**Bundles.** The entry is bundled with rolldown into `.reel/cache/` (kept until a file changes),
with a source map: errors and check problems name the source `file:line`. `.tsx`/`.jsx` entries
are compiled with Solid's compiler (see [Solid](#solid-js-stackreelsolid)).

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
| `background?` | `#rrggbb`, `#rrggbbaa` or `0xRRGGBBAA`. Default black |
| `audio?` | `AudioTrack[]`, mixed into the video's soundtrack |
| `textOverflow?` | `"warn"` (default) or `"error"`: what a text that does not fit does to a render |
| `setup(stage)` | Runs once (may be async): builds nodes, loads images and fonts, and returns a `Draw`, `(frame) => void`, that poses the scene for any frame. May return nothing when sequences pose everything |

Types: `Composition<Ctx>`, `CompositionConfig` (every field but `setup`), `Draw`.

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
| `font(family, src, descriptors?)` | Loads a font face before the first frame |
| `image(src)` | Loads and decodes an image before the first frame; resolves `{ width, height }` |
| `blur(src, radius)` | A blurred copy of an image (made once), as a URL for `src` |
| `variableBlur(src, maxRadius, props?, parent?)` | An image whose blur radius can change per frame (below): resolves a `VariableBlur`, `{ node, radius, maxRadius, levels }` |
| `config`, `renderer`, `root` | The composition's config, the renderer, and the node new nodes go under |

**Node props** (`StageNodeProps`, the renderer's `NodeProps` plus `wrap` and `name`; `name`
labels the node in `reel check`'s problems): `x y w h scale alpha
hidden`; `color colorEnd gradient` (`"vertical"` or `"horizontal"`); `radius border shadow`;
`src fit` (images); `text fontSize fontFamily fontWeight lineHeight maxLines textAlign wrap`
(text); `layout gap padding justify align` (rows and columns); `clip`. Set any of them on the
node in the `Draw` function. Their details are in the renderer's `src/node.ts`.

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
| `ElementProps` | The props of `<view>` and `<text>` |

Each frame sets the frame signal and flushes, so everything updates synchronously before the
frame is drawn. Keep the rule: what you draw depends on the frame only.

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
  `"auto"`), `bitrate` (8e6), `audioBitrate` (192e3), `from`, `to`, `segments` (2), `canvas`,
  `onProgress(share)`.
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
| `composition-invalid` | `defineComposition` refused the config (odd size, fps, length, no setup) | Fix the config |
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
{ from, to, step, checked }, summary: { errors, warnings, info }, problems, timings }`):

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
where it rests.

| Code | Severity | What |
| --- | --- | --- |
| `text-overflow` | error | A text is cut with an ellipsis (too wide for one line, a word wider than its box, or more lines than `maxLines`) |
| `text-too-tall` | error | A wrapped text is taller than its `h` |
| `text-wrapped` | warning | A stage text wraps though `wrap` is not set (it has a `maxLines` above 1) |
| `text-orphan` | info | A wrapped text leaves one word alone on its last line |
| `text-overlap` | warning | Two texts at rest overlap by more than a quarter of a line |
| `text-unsafe` | warning | A text at rest reaches outside the title-safe area (`--title-safe`, 90%) |
| `text-too-small` | warning | A text is smaller than `--min-font-size` (24 px at 1080p) |
| `low-contrast` | warning | A text at rest has less contrast than `--min-contrast` (4.5:1; 3:1 at 40 px and up) against the pixels behind it (its tenth worst) |
| `font-missing` | warning | A font family that is not loaded: its texts use a fallback |
| `offscreen` | warning | An element is shown but outside the picture in every checked frame |
| `empty-frame` | warning | A run of frames shows one flat color (a run under half a second at the start or end is a fade, not reported) |
| `asset-failed` | error | An image, font or audio file did not load in the page |
| `asset-missing` | error | A path like `"/name.jpg"` in the source (or a JSON file it imports) has no file in the public folder |
| `nondeterministic` | error | `Math.random()`, `Date.now()`, `new Date()` or `performance.now()` in the source |
| `audio-out-of-range` | warning | An audio track starts after the last frame |
| `bundle-failed`, `composition-invalid`, `setup-failed`, `pose-failed` | error | The composition did not build or start: one problem with its `file:line` |

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()`, no state carried between
  frames. That is what makes stills, ranges and parallel encoders exact (a test checks that a
  frame renders the same pixels however it is reached).
- Load everything in `setup` (or through `stage.ready`); a `Draw` function only sets props.
- Check with `reel sheet` and `reel check` before rendering: a text that does not fit warns (or
  fails with `textOverflow: "error"`), and the check lists every problem it sees.
