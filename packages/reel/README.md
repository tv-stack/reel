# @js-stack/reel

Video as code. A video is a composition whose every frame is a pure function of `frame`. It is
drawn on the GPU (WebGL, through `@tv-stack/renderer`) in headless Chromium, encoded in the page
with WebCodecs (H.264, and AAC or Opus for audio) and muxed to MP4. No frame is screenshotted.

- [Quick start](#quick-start)
- [The CLI](#the-cli)
- [Core API](#core-api-js-stackreel) (`@js-stack/reel`)
- [The stage](#the-stage) (what `setup` gets)
- [Solid](#solid-js-stackreelsolid) (`@js-stack/reel/solid`)
- [In a web page](#in-a-web-page-js-stackreelbrowser) (`@js-stack/reel/browser`)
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

## The CLI

```
reel render <entry> [-o out.mp4] [--hw | --sw] [--bitrate 8M] [--audio-bitrate 192k]
                    [--segments 3] [--pages 1] [--frames a:b] [--json]
reel still  <entry> [--frame N] [-o out.png|.jpg|.webp] [--no-daemon] [--json]
reel daemon         # the daemon in the foreground
reel stop           # stops this folder's daemon
```

| Option | What | Default |
| --- | --- | --- |
| `-o, --output` | Output file | `out/<entry>.mp4`, `out/<entry>-<N>.png` |
| `--sw` / `--hw` | Software H.264 (OpenH264) or hardware (VideoToolbox on macOS) | `--sw` (the faster) |
| `--bitrate` | Video bits per second (`k`, `M`) | `8M` |
| `--audio-bitrate` | Audio bits per second | `192k` |
| `--segments` | Encoders at once, each on its own run of frames starting on a key frame | `3` |
| `--pages` | Browser pages (renderer processes) sharing the runs | `1` |
| `--frames a:b` | Render frames `a` to `b - 1` | all |
| `--frame` | The frame of a still | `0` |
| `--public` | Folder served at `/` (images, fonts, audio) | `<entry dir>/public`, else `./public` |
| `--chrome` | Chrome or Chromium binary | `REEL_CHROME`, else Playwright's |
| `--no-daemon` | A still renders in this process | off |
| `--idle` | Seconds an idle daemon waits before it exits | `600` |
| `--json` | Print the result (and the time of each step) as JSON | off |

**The daemon.** `reel still` sends the frame to a daemon for the current folder (a Unix socket),
and starts one in the background the first time. The daemon keeps the browser, the page, the GL
context, the decoded images and the bundle, so a warm still only poses, draws and encodes one
frame. It rebuilds the bundle when a file of the composition changes. `reel render` uses a
running daemon too, but never starts one. Its log is `.reel/daemon.log`.

**Bundles.** The entry is bundled with rolldown into `.reel/cache/` (kept until a file changes).
`.tsx`/`.jsx` entries are compiled with Solid's compiler (see [Solid](#solid-js-stackreelsolid)).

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
| `config`, `renderer`, `root` | The composition's config, the renderer, and the node new nodes go under |

**Node props** (`StageNodeProps`, the renderer's `NodeProps` plus `wrap`): `x y w h scale alpha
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

## Rules

- Every frame depends on `frame` only: no clocks, no `Math.random()`, no state carried between
  frames. That is what makes stills, ranges and parallel encoders exact (a test checks that a
  frame renders the same pixels however it is reached).
- Load everything in `setup` (or through `stage.ready`); a `Draw` function only sets props.
- Check text with a still: a text that does not fit warns (or fails with `textOverflow: "error"`).
