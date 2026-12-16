# reel: video as code

reel makes MP4 videos from TypeScript. A video is a **composition**: `setup(stage)` builds a
scene once, and returns a function that poses it for any frame number. Every frame is a pure
function of `frame`, so any frame can be drawn on its own, in any order, in any process.

reel draws on the GPU (WebGL) in headless Chromium and encodes in the page with WebCodecs:
H.264, and AAC for audio. Encoded chunks stream to Node and are written to an MP4. No frame is
ever screenshotted.

<!-- media:demo -->

```ts
import { defineComposition, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 150, background: "#101820",
  setup(stage) {
    const title = stage.node({ x: 160, y: 440, w: 1600, text: "Hello", fontSize: 140, color: "#ffffff" });
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15, 135, 149], [0, 1, 1, 0]);
      title.x = interpolate(spring({ frame, fps: 30 }), [0, 1], [-900, 160]);
    };
  },
});
```

```sh
reel still intro.ts --frame 30     # one frame, under 0.1 s once warm
reel sheet intro.ts                # 12 frames of the whole video in one image
reel check intro.ts                # problems with a code, the frames, file:line and a fix
reel render intro.ts               # the MP4: about 1 s for 10 s of 1080p
```

## What you get

- **A fast loop.** Stills and contact sheets in under 0.1 s from a warm daemon, so you (or an
  agent) can look at every change.
- **`reel check`.** It renders sampled frames and reports cut or covered text, text outside the
  title-safe area, low contrast, missing fonts and files, empty frames and clocks in the source.
  Each problem has a stable code, its frames, the element and the source line.
- **Fast renders.** A 10 s 1080p video in 0.8 to 1.1 s on a laptop. Runs of frames are encoded
  at once and joined without encoding again. `--deterministic` gives the same bytes on every
  run.
- **A studio.** `reel studio` edits layers, timing and code in one window; `reel preview` plays, scrubs and hot-reloads on the same frame in about 60 to
  90 ms, with problems marked on the timeline and an editor for JSON data.
- **Your way of writing.** The stage API, or Solid or React JSX. Audio tracks with fades and
  trims. Fonts, images and blurs (one that can change per frame). A page can make the MP4 by
  itself (`renderToBlob`).
- **Made for agents.** `--json` on every command, errors with stable codes and hints, and an
  agent skill (`reel add-skills`).

## Where to go next

- [Getting started](getting-started.md): install, first video, the loop.
- [Guides](guides/loop.md): still, sheet and check; timing; text; audio; templates; the studio;
  rendering; Solid and React; in a web page.
- [Examples](examples.md): small projects with their videos.
- [API reference](reference/api.md), generated from the package's exports, and the
  [CLI reference](reference/cli.md), with every option, error code and check code.
- [Benchmark](benchmark.md): how fast, on what machine, and how to run it yourself.
