# Phase 0 bench results

## Verdict: go

The criteria were: reel at least 3x faster than Remotion end to end, and equal to or faster than
FFrames on scene (c). Both hold on this Mac, the second one narrowly:

- **Against Remotion, 5.6x to 9.4x faster** (best mode of each tool against the best of the
  other): title 1.13 s vs 7.61 s, posters 1.35 s vs 7.57 s, blur 1.46 s vs 13.78 s. With the
  hardware encoder, reel is still 3.5x to 6.1x faster.
- **Against FFrames on scene (c), 1.2x faster**: 1.46 s vs 1.75 s (FFrames with Skia on Metal and
  VideoToolbox, its fastest setup). The margin is thin, and it comes from reel's software path with
  two encoders working at once (`--segments 2`, the default). With one encoder reel took 1.88 s
  (slower than FFrames), and with Chrome's hardware encoder it takes 2.26 s (also slower). On
  scenes (a) and (b) reel is also ahead: 1.13 s vs 1.72 s and 1.35 s vs 1.75 s.

What the numbers do not show in reel's favour: FFrames draws a single still in 40 to 60 ms
against reel's 0.5 to 0.7 s (reel starts a browser), and FFrames' hardware path is faster than
Chrome's. What they do not show in FFrames' favour: an FFrames video is a Rust program, so every
edit is a compile (the first build took 3.5 minutes and 4.5 GB of disk), and its images are
decoded at compile time, not during the render.

<!-- table:start -->
| Scene | Tool | Encode / backend | Time to MP4 (median of 3) | fps | Peak memory | File size | reel's best is |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| title | reel | hw (WebCodecs, VideoToolbox) | 2.13 s | 141 | 511 MB | 2.4 MB |  |
| title | reel | sw (WebCodecs, OpenH264) | 1.13 s | 264.7 | 582 MB | 3.5 MB |  |
| title | remotion | sw (x264, CRF 18) | 7.67 s | 39.1 | 2330 MB | 2.7 MB | 6.8x faster |
| title | remotion | hw (VideoToolbox) | 7.61 s | 39.4 | 1804 MB | 7.5 MB | 6.7x faster |
| title | revideo | sw (ffmpeg exporter, x264) | 6.38 s | 47 | 1383 MB | 0.7 MB | 5.6x faster |
| title | fframes | sw (x264, CRF 18), CPU renderer | 2.29 s | 131.1 | 1751 MB | 1.3 MB | 2.0x faster |
| title | fframes | sw (x264, CRF 18), Skia on Metal | 2.15 s | 139.4 | 2220 MB | 1.3 MB | 1.9x faster |
| title | fframes | hw (VideoToolbox), Skia on Metal | 1.72 s | 174.7 | 55 MB | 2.1 MB | 1.5x faster |
| posters | reel | hw (WebCodecs, VideoToolbox) | 2.16 s | 138.6 | 597 MB | 6.8 MB |  |
| posters | reel | sw (WebCodecs, OpenH264) | 1.35 s | 222.9 | 660 MB | 9.9 MB |  |
| posters | remotion | sw (x264, CRF 18) | 8.21 s | 36.5 | 2602 MB | 3.4 MB | 6.1x faster |
| posters | remotion | hw (VideoToolbox) | 7.57 s | 39.6 | 2143 MB | 17.6 MB | 5.6x faster |
| posters | revideo | sw (ffmpeg exporter, x264) | 12.58 s | 23.8 | 1634 MB | 0.8 MB | 9.3x faster |
| posters | fframes | sw (x264, CRF 18), CPU renderer | 5.31 s | 56.5 | 1936 MB | 2 MB | 3.9x faster |
| posters | fframes | sw (x264, CRF 18), Skia on Metal | 2.41 s | 124.3 | 2605 MB | 1.9 MB | 1.8x faster |
| posters | fframes | hw (VideoToolbox), Skia on Metal | 1.75 s | 171 | 200 MB | 7.1 MB | 1.3x faster |
| blur | reel | hw (WebCodecs, VideoToolbox) | 2.26 s | 132.6 | 688 MB | 9 MB |  |
| blur | reel | sw (WebCodecs, OpenH264) | 1.46 s | 205.1 | 747 MB | 8.7 MB |  |
| blur | remotion | sw (x264, CRF 18) | 15.72 s | 19.1 | 2830 MB | 10.9 MB | 10.7x faster |
| blur | remotion | hw (VideoToolbox) | 13.78 s | 21.8 | 2384 MB | 16.3 MB | 9.4x faster |
| blur | revideo | sw (ffmpeg exporter, x264) | 17.43 s | 17.2 | 1561 MB | 4.5 MB | 11.9x faster |
| blur | fframes | sw (x264, CRF 18), CPU renderer | 15.45 s | 19.4 | 2953 MB | 7.4 MB | 10.6x faster |
| blur | fframes | sw (x264, CRF 18), Skia on Metal | 4.40 s | 68.2 | 2648 MB | 7.9 MB | 3.0x faster |
| blur | fframes | hw (VideoToolbox), Skia on Metal | 1.75 s | 171.3 | 141 MB | 8.1 MB | 1.2x faster |

| Scene | Tool | Still, cold | Still, warm (median of 3) |
| --- | --- | ---: | ---: |
| title | reel | 534 ms | 526 ms |
| title | remotion | 7369 ms | 2056 ms |
| title | fframes | 78 ms | 41 ms |
| posters | reel | 610 ms | 574 ms |
| posters | remotion | 6690 ms | 2082 ms |
| posters | fframes | 219 ms | 63 ms |
| blur | reel | 695 ms | 681 ms |
| blur | remotion | 6755 ms | 2159 ms |
| blur | fframes | 124 ms | 62 ms |

Machine: Apple M2, 16 GB, macOS 27.2.1, Node v22.23.2.
<!-- table:end -->

"reel's best is" compares each row with reel's fastest mode on the same scene.

## Agent test

Each tool got a fresh Claude agent and the same brief: "10-second intro for a film: poster,
title, rating, fade out" (1920x1080, 30 fps, the same poster image). Each worked in its own
folder with the tool installed, could read the tool's installed source and the bench scenes of
that tool, logged every render and still in `LOG.md`, and checked its own output.

<!-- agents:start -->
| Tool | Wall time | Builds | Renders | Stills | Fixes | What was fixed | Frame at 5 s |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| reel | 80 s | none | 2 | 2 | 2 | a title that wrapped over the tagline; a fade-out where a parent's alpha brightened the backdrop | [reel.jpg](agent/reel.jpg) |
| Remotion | 61 s | none | 1 | 1 | 0 | nothing | [remotion.jpg](agent/remotion.jpg) |
| Revideo | 125 s | none | 2 | none (no still command) | 1 | a title off the right edge; 302 frames instead of 300 | [revideo.jpg](agent/revideo.jpg) |
| FFrames | 351 s | 4 (first about 4 min with FFmpeg; then 7 to 8 s) | 1 | 4 | 3 | a missing trait import from the crate's own example; a zero-width rect warning; a 0.5 px sliver | [fframes.jpg](agent/fframes.jpg) |

All four met the brief (checked by the agents and again by eye: the frames linked above). One
agent per tool is a single sample: read the counts as a feel, not a measure. The reel, Remotion
and Revideo agents ran at the same time; the FFrames one ran alone. The Remotion agent needed no
fix with an API it already knew well; the reel agent's two fixes came from things AGENTS.md did
not say (a parent's `alpha` fades each child on its own; text wraps silently), which AGENTS.md
now says. Each agent's source and log are in `bench/agent/` and `bench/<tool>/agent/`.
<!-- agents:end -->

## Method

- **Machine.** See the line under the table. Nothing else heavy ran during the render
  measurements. Disk was nearly full, which ruled out more runs and some setups (below).
- **Scenes** (1920x1080, 30 fps, 300 frames), the same moves in every tool, each frame computed
  from its number: (a) `title`: gradient, a title springing in, a growing bar, a subtitle, a
  ticker, a fade out; (b) `posters`: 50 posters (400x600 JPEG) in 5 rows sliding in turn;
  (c) `blur`: 6 photos (1920x1080 JPEG), each blurred 24 px as the background, zooming, with the
  sharp photo sliding up on top with a shadow and rounded corners, cross-fading. Sources:
  `bench/reel/scenes`, `bench/remotion/src`, `bench/revideo/src/scenes`, `bench/fframes/src/main.rs`.
  Images are in `bench/assets` (made with `bench/make-assets.sh`).
- **Versions.** reel at this commit (renderer pinned in `scripts/stack.mjs`); Remotion 4.0.549;
  Revideo 0.11.0; FFrames 1.4.5-rc.7 (MIT). Each has its own folder and dependencies.
- **One browser.** reel, Remotion and Revideo all ran on the same Chromium: Playwright's
  headless shell 1259 (`REEL_CHROME`). No tool downloaded its own.
- **Time to MP4** is the wall time of the whole command, from process start to exit: start-up,
  bundling, browser launch, image loading, drawing, encoding and muxing. Three runs; the table
  shows the median. Caches were as a user would have them after the first run (bundles, the
  OS's shader cache); the first run of each setup is one of the three.
- **fps** is 300 frames divided by the median time to MP4, so it includes start-up.
- **Peak memory** is the highest sum of the resident memory of the command and all its child
  processes (browser, GPU and encoder processes included), sampled every 100 ms with `ps`. GPU
  memory is not resident memory and is not counted, which flatters the GPU setups (most visible
  for FFrames with VideoToolbox).
- **File size** is the MP4 the command wrote. Encoders and settings differ: reel 8 Mbit/s
  (OpenH264 in software, VideoToolbox in hardware, both through WebCodecs); Remotion x264 CRF 18
  or VideoToolbox; Revideo x264 at FFmpeg's defaults (CRF 23, hence the small files); FFrames x264
  CRF 18 or VideoToolbox at 8 Mbit/s. Every output was checked by eye at the same frames.
  Revideo writes 301 frames for a 300-frame scene and adds a silent AAC track; both are in its
  time.
- **Stills** render frame 150 to a PNG. Cold: caches cleared first (reel's bundle cache,
  Remotion's webpack cache). Warm: the median of 3 more runs of the same command. Revideo 0.11 has
  no single-frame command (a still means rendering a video), so it has no row.
- **Hardware encoding** is a mode of reel, Remotion and FFrames. Revideo 0.11's FFmpeg exporter
  always uses x264, so it has only a software row.
- **FFrames setups.** Its default CPU renderer, and Skia on Metal (`--renderer gpu`), each with
  x264, and Skia on Metal with VideoToolbox. Its prebuilt FFmpeg wants a newer libx264 than
  Homebrew's, so `bench/fframes/build.sh` builds FFmpeg from source against Homebrew's x264.
- **reel's blur** is done once per image when the scene is set up (a 24 px Canvas2D blur, kept as
  an image); the other tools blur on every frame (CSS or canvas filters, SVG `feGaussianBlur`).
  The video looks the same because the blur radius does not change; a scene that animated the
  radius would cost reel more.
- **Reproduce:** see "Bench" in `AGENTS.md`. `node bench/run.mjs` reruns everything and rewrites
  the table above from `bench/results.json`.
