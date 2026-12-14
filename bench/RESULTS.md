# Bench results

## Phase 2: the agent loop

Phase 2 made reel easier for an agent to get right on the first try: `reel sheet` (many frames in
one image), `reel check` (problems as JSON, with codes, frames, the element, `file:line` and a
fix), JSON errors with stable codes on every command, a skill (`reel add-skills`) and three
templates (`reel init`). Same machine as phase 1 (below).

**Sheets and checks** on the bench scenes (1920x1080, 30 fps, 10 s = 300 frames), through the
daemon. "Wall" is the whole command, from process start (Node's start is about 55 ms of it);
"in the daemon" is the daemon's own time. Warm: median of 3, after the cold run started the
daemon; cold: the daemon stopped and the bundle cache cleared first.

| Scene | Sheet of 12 frames, warm: wall (in the daemon) | Sheet, cold | Check of 61 frames (every 5th and the last), warm: wall (in the daemon) |
| --- | ---: | ---: | ---: |
| title | 80 ms (22 ms) | 410 ms | 410 ms (351 ms) |
| posters | 90 ms (30 ms) | 450 ms | 270 ms (212 ms) |
| blur | 90 ms (31 ms) | 500 ms | 250 ms (194 ms) |

A warm sheet costs about what a warm still did in phase 1: 12 frames are drawn and copied
scaled into one canvas, and only that canvas is encoded (JPEG by default). A check draws each
sampled frame, reads it back once (empty frames), and when texts are on screen draws it again
without them and reads it back (the pixels behind each text, for contrast): title has texts on
every frame, hence its higher time. The first check in a folder also starts the daemon, like a
still (about 0.5 s).

**Hardware and software encoders together** (phase 1 leftover): one segment on VideoToolbox and
the others on OpenH264, on the title scene. Not kept:

| Encoders (title scene) | Time to MP4, median of 3 |
| --- | ---: |
| 3 software (the default) | 0.82 s |
| 4 software | 0.89 s |
| 1 hardware + 2 software | 0.92 s |
| 1 hardware + 3 software | 0.87 s |

The mix is slower, because the segments advance together and the hardware encoder is the
slowest of them (Chrome's VideoToolbox path tops out near 150 to 195 fps here). It also cannot
make a valid file as is: the two encoders write different stream headers (SPS/PPS: VideoToolbox
and OpenH264 set different constraint flags and parameters), and one MP4 track holds one `avcC`.

<!-- agent2:start -->
**Agent test, phase 2.** The phase 0 brief again ("10-second intro for a film: poster, title,
rating, fade out", 1920x1080, 30 fps, the same poster), a fresh Claude agent, and only the docs:
the skill that `reel add-skills` installs and the package README. It could not read reel's source
or the bench scenes (phase 0's agent could). It logged every command in `LOG.md`.

| Run | Wall time | Renders | Stills | Sheets | Checks | Fixes | What was fixed | Frame at 5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| reel, phase 2 | 67 s | 1 | 2 | 1 | 2 | 1 | a lone word on the tagline's last line (`text-orphan`, an info), fixed by a narrower `w` before the render | [reel-phase2.jpg](agent/reel-phase2.jpg) |
| reel, phase 0 | 80 s | 2 | 2 | (none) | (none) | 2 | a title that wrapped over the tagline; a fade-out where a parent's alpha brightened the backdrop | [reel.jpg](agent/reel.jpg) |
| Remotion, phase 0 (the best then) | 61 s | 1 | 1 | | | 0 | nothing | [remotion.jpg](agent/remotion.jpg) |

The target was no more fixes than phase 0's best tool (0). It is missed by one, and that one is a
typographic choice the check reported as info, found before the only render; the video had no
error at any point. Phase 0's two real bugs (the wrapped title, the group fade) did not happen:
the skill's fit-then-place pattern and its `stage.cover` rule were followed as written. The agent
finished in 67 s with one render (phase 0: 80 s, two renders). One sample, so read it as a feel.
What the agent missed in the docs, now added to the skill: the default scale pivot (the center),
which font a text without `stage.font` gets (the browser's `sans-serif`), that symbols such as
★ depend on that font, and that the render's output line gives the frame count. Source and log:
`bench/agent/reel-phase2/`.
<!-- agent2:end -->

## Phase 1
Phase 1 had two targets on this Mac: a warm still under 100 ms, and reel at least 1.3x faster than
FFrames on scene (c) `blur`. Both hold:

- **Blur scene: 1.15 s against FFrames' 1.75 s, 1.52x faster** (FFrames with Skia on Metal and
  VideoToolbox, its fastest setup). Phase 0 took 1.46 s (1.2x). The win does not rest on parallel
  encoders alone: with one encoder reel now takes about 1.5 s, still ahead of FFrames.
- **Stills: 79 to 91 ms warm** (phase 0: 526 to 681 ms), **451 to 529 ms cold**. A warm still goes
  to a daemon that keeps the browser, the page, the GL context, the bundle and the decoded images;
  only the frame is drawn and encoded to PNG (Chrome's PNG encoder is about 25 ms of it).
  FFrames is still faster at 42 to 64 ms warm.
- **Every scene is faster than phase 0**: title 1.13 → 0.83 s, posters 1.35 → 1.10 s, blur
  1.46 → 1.15 s. Against Remotion, reel is 6.9x to 13.5x faster; against Revideo 7.9x to 15.3x.

What changed, and what was tried and dropped:

| Change | Effect on blur | Kept |
| --- | --- | --- |
| A small CDP client over a pipe in place of Playwright (whose import alone took about 210 ms); Chrome starts while the bundle is built | about −0.25 s on every command | yes |
| The blur made at a quarter of the size (Canvas2D filter), written as JPEG, scaled up on the GPU | a sixteenth of the pixels to blur at setup; the page is ready (images loaded, blurs made) in about 230 ms | yes |
| 3 software encoders on runs of frames that start on key frames (default `--segments 3`) | 1.5 → 1.15 s | yes |
| Several pages (`--pages n`), each a separate renderer process | no gain over segments in one page: the encoders, not the drawing, are the limit | option, default 1 |
| Hardware encoding (VideoToolbox through Chrome) | about 2.0 s at any number of encoders or pages: Chrome's path tops out near 150 to 195 fps on this machine | option `--hw` |
| RGBA to I420 on the GPU and reading it back (a quarter less data) with a pixel buffer | slower: the readback stalls, and a WebGL canvas copied into another context gives an older frame | no |
| Asynchronous readback (fence, then read) | no change | no |
| PNG of a still encoded on the GPU side and uploaded raw | the 6 MB upload took 160 ms, more than Chrome's PNG encoder | no |

Encoding trade-offs: software encoding with 3 encoders is the fastest and is the default; it uses
every core (about 740 MB peak). Hardware encoding leaves the CPU nearly idle and makes smaller
files at the same bitrate, but is slower here. More segments than 3 do not help on 8 cores.

<!-- table:start -->
| Scene | Tool | Encode / backend | Time to MP4 (median of 3) | fps | Peak memory | File size | reel's best is |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| title | reel | hw (WebCodecs, VideoToolbox, 3 encoders) | 1.90 s | 157.7 | 520 MB | 2.1 MB |  |
| title | reel | sw (WebCodecs, OpenH264, 3 encoders) | 0.83 s | 359.8 | 611 MB | 3.5 MB |  |
| title | remotion | sw (x264, CRF 18) | 8.05 s | 37.2 | 2328 MB | 2.7 MB | 9.7x faster |
| title | remotion | hw (VideoToolbox) | 7.54 s | 39.8 | 1796 MB | 7.5 MB | 9.0x faster |
| title | revideo | sw (ffmpeg exporter, x264) | 6.59 s | 45.5 | 1452 MB | 0.7 MB | 7.9x faster |
| title | fframes | sw (x264, CRF 18), CPU renderer | 2.32 s | 129.1 | 1750 MB | 1.3 MB | 2.8x faster |
| title | fframes | sw (x264, CRF 18), Skia on Metal | 1.86 s | 161.6 | 2501 MB | 1.3 MB | 2.2x faster |
| title | fframes | hw (VideoToolbox), Skia on Metal | 1.72 s | 174.5 | 55 MB | 2.1 MB | 2.1x faster |
| posters | reel | hw (WebCodecs, VideoToolbox, 3 encoders) | 1.95 s | 153.7 | 612 MB | 6.3 MB |  |
| posters | reel | sw (WebCodecs, OpenH264, 3 encoders) | 1.10 s | 272.3 | 720 MB | 9.8 MB |  |
| posters | remotion | sw (x264, CRF 18) | 8.25 s | 36.4 | 2657 MB | 3.4 MB | 7.5x faster |
| posters | remotion | hw (VideoToolbox) | 7.61 s | 39.4 | 2148 MB | 17.6 MB | 6.9x faster |
| posters | revideo | sw (ffmpeg exporter, x264) | 12.60 s | 23.8 | 1692 MB | 0.8 MB | 11.4x faster |
| posters | fframes | sw (x264, CRF 18), CPU renderer | 5.53 s | 54.2 | 1801 MB | 2 MB | 5.0x faster |
| posters | fframes | sw (x264, CRF 18), Skia on Metal | 2.40 s | 125.1 | 2613 MB | 1.9 MB | 2.2x faster |
| posters | fframes | hw (VideoToolbox), Skia on Metal | 1.76 s | 170.6 | 212 MB | 7.1 MB | 1.6x faster |
| blur | reel | hw (WebCodecs, VideoToolbox, 3 encoders) | 1.99 s | 150.6 | 651 MB | 8.6 MB |  |
| blur | reel | sw (WebCodecs, OpenH264, 3 encoders) | 1.15 s | 261.6 | 737 MB | 7.9 MB |  |
| blur | remotion | sw (x264, CRF 18) | 15.44 s | 19.4 | 2786 MB | 10.9 MB | 13.5x faster |
| blur | remotion | hw (VideoToolbox) | 13.38 s | 22.4 | 2325 MB | 16.3 MB | 11.7x faster |
| blur | revideo | sw (ffmpeg exporter, x264) | 17.59 s | 17.1 | 1586 MB | 4.5 MB | 15.3x faster |
| blur | fframes | sw (x264, CRF 18), CPU renderer | 15.13 s | 19.8 | 2983 MB | 7.4 MB | 13.2x faster |
| blur | fframes | sw (x264, CRF 18), Skia on Metal | 4.60 s | 65.2 | 2630 MB | 7.9 MB | 4.0x faster |
| blur | fframes | hw (VideoToolbox), Skia on Metal | 1.75 s | 171 | 142 MB | 8.1 MB | 1.5x faster |

| Scene | Tool | Still, cold | Still, warm (median of 3) |
| --- | --- | ---: | ---: |
| title | reel | 529 ms | 79 ms |
| title | remotion | 7307 ms | 2028 ms |
| title | fframes | 88 ms | 42 ms |
| posters | reel | 451 ms | 87 ms |
| posters | remotion | 6469 ms | 2079 ms |
| posters | fframes | 225 ms | 64 ms |
| blur | reel | 492 ms | 91 ms |
| blur | remotion | 6290 ms | 2157 ms |
| blur | fframes | 129 ms | 62 ms |

Machine: Apple M2, 16 GB, macOS 27.2.1, Node v22.23.2.
<!-- table:end -->

"reel's best is" compares each row with reel's fastest mode on the same scene. Phase 0 (same
machine): reel sw 1.13 / 1.35 / 1.46 s and hw 2.13 / 2.16 / 2.26 s on title / posters / blur;
stills 534 to 695 ms cold and 526 to 681 ms warm. The other tools' times moved by less than 5%.

## Agent test (phase 0)

Run in phase 0. Each tool got a fresh Claude agent and the same brief: "10-second intro for a film: poster,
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

## Method (phases 0 and 1)

- **Machine.** See the line under the table. Nothing else heavy ran during the render
  measurements. Disk was tight, which ruled out more runs and some setups (below).
- **reel's settings** are its defaults: software (`--sw`), 3 encoders, 1 page, 8 Mbit/s; the hw
  rows add `--hw`.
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
- **Stills** render frame 150 to a PNG. Cold: caches cleared first (reel's bundle cache and its
  daemon stopped, so the cold run includes starting the browser; Remotion's webpack cache). Warm:
  the median of 3 more runs of the same command; reel's go to the daemon the cold run started,
  as they do while a video is being written. Revideo 0.11 has
  no single-frame command (a still means rendering a video), so it has no row.
- **Hardware encoding** is a mode of reel, Remotion and FFrames. Revideo 0.11's FFmpeg exporter
  always uses x264, so it has only a software row.
- **FFrames setups.** Its default CPU renderer, and Skia on Metal (`--renderer gpu`), each with
  x264, and Skia on Metal with VideoToolbox. Its prebuilt FFmpeg wants a newer libx264 than
  Homebrew's, so `bench/fframes/build.sh` builds FFmpeg from source against Homebrew's x264.
- **reel's blur** is done once per image when the scene is set up (a 24 px Canvas2D blur at a
  quarter of the size, kept as an image and scaled up when drawn); the other tools blur on every frame (CSS or canvas filters, SVG `feGaussianBlur`).
  The video looks the same because the blur radius does not change; a scene that animated the
  radius would cost reel more.
- **Reproduce:** see "Bench" in `AGENTS.md`. `node bench/run.mjs` reruns everything and rewrites
  the table above from `bench/results.json`.
