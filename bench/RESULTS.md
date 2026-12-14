# Bench results

## Speed, batch 1: render through the daemon, early Chrome, encoder cap, `--content detail`

Same machine (Apple M2, 8 cores, 16 GB), Chrome's headless shell, 1080p30, software encoding.
Before: `main` at 9c68c83; after: this change. Median of 5 (wall time of the whole command,
peak memory of the process tree, Chrome included).

| Case | Before | After |
| --- | ---: | ---: |
| Render 10 s title / posters / blur, cold (`--no-daemon`) | 0.83 / 1.10 / 1.05 s | 0.81 / 1.09 / 1.04 s |
| Memory, same | 707 / 798 / 784 MB | 697 / 790 / 781 MB |
| Render 10 s title / posters / blur, `reel render` with a daemon running | 0.83 / 1.10 / 1.05 s (always in the process) | **0.56 / 0.81 / 0.76 s** |
| Render 60 s posters, cold | 4.34 s, 946 MB | 4.27 s, 852 MB |
| Render 60 s blur, cold | 4.54 s, 1014 MB | 4.45 s, 915 MB |
| Render 60 s posters / blur, warm daemon | 4.11 / 4.26 s | 4.13 / 4.20 s |
| Render 60 s `--deterministic`, warm daemon | 4.53 s | 4.44 s |
| First render in a folder (starts the daemon) | 0.83 s (in the process) | 0.89 s (once) |
| Still title / posters / blur, cold | 446 / 464 / 652 ms | 436 / 420 / 603 ms |
| Still, warm daemon | 77 to 91 ms | the same |
| Still `--no-daemon` (posters) | 380 ms | 330 ms |
| Content scenes: clip / chart (default) | 1.78 / 1.07 s | 1.78 / 1.07 s |
| Content scenes: clip / chart (`--deterministic`) | 1.58 / 1.18 s | 1.58 / 1.17 s |

- **Render through the daemon.** `reel render` now goes to the folder's daemon like `still`,
  `sheet` and `check` (plain JS on that path: `bin/reel.js` and `client.js`, no CLI import), so
  the browser, page, images and bundle are already there: 0.27 to 0.29 s less per 10 s render.
  The first command in a folder pays the daemon's start (about +50 ms, once). `--no-daemon` keeps
  the old path; the benchmark's comparison rows use it.
- **Chrome starts before the CLI loads.** `bin/reel.js` spawns Chrome when the command will need
  one in this process (the daemon, or `--no-daemon`) and the session adopts it: 40 to 50 ms off
  cold stills and `--no-daemon` commands. Cold renders are encoder-bound and barely move.
- **Rolldown** was already loaded only on a bundle cache miss; nothing to change there.
- **At most 4 encoders from 20 s on.** The posters scene at 4 / 5 / 6 encoders (ms): 300 frames
  1067 / 1011 / 1009; 450 frames 1584 / 1340 / 1321; 600 frames 1621 / 1690 / 1650; 900 frames
  2292 / 2349 / 2291; 1800 frames 4252 / 4370 / 4401. Below 20 s more encoders still win;
  from 20 s on, 4 are as fast or faster and hold less memory (about 90 to 100 MB less at 60 s).
- **`--content detail`** (`contentHint: "detail"`, OpenH264's screen-content mode), 10 s, 8 Mbit/s:

  | Scene | default: time, size, PSNR | detail: time, size, PSNR |
  | --- | --- | --- |
  | title | 823 ms, 3.46 MB, 55.8 dB | 909 ms, 1.20 MB, 49.2 dB |
  | posters | 1104 ms, 9.77 MB, 51.1 dB | 1068 ms, 3.37 MB, 46.1 dB |
  | blur | 1060 ms, 7.89 MB, 36.9 dB | 1411 ms, 5.31 MB, 40.5 dB |

  On the title the bitrate is mostly ignored (4 and 16 Mbit/s give the same file); the blur
  follows it (4 Mbit/s: 4.10 MB, 38.5 dB; 16 Mbit/s: 6.68 MB, 42.7 dB). It stays deterministic
  (a browser test compares `--deterministic` renders by flag, by composition and through the daemon).

## Phase 5: agents faster than with Remotion

<!-- agent5:start -->
**Agent test, phase 5.** The same brief as phases 0 to 4 ("10-second intro for a film: poster,
title, rating, fade out", 1920x1080, 30 fps, the same poster), now written down in
[`agent/brief.md`](agent/brief.md) and run by [`agent/run.mjs`](agent/run.mjs): three fresh
Claude agents (Claude Code 2.1.346 in print mode, `claude-opus-5-5`) at the same time on the
same machine, each in its own folder with only the poster, the documentation (the docs site's
getting started and guides, and the package README its references are built from) and the
skill; no reel source, no examples. Each logged its commands in `LOG.md` between a `start` and
an `end` time, as in phases 2 to 4.

| Run | Wall time (logged) | Agent process | Commands | Renders | Stills | Sheets | Checks | Fixes | Frame at 5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 36 s | 47 s | 4 | 1 | 1 | 1 (with the check) | 1 (`check --sheet`) | 0 | [reel-phase5-1.jpg](agent/reel-phase5-1.jpg) |
| 2 | 36 s | 47 s | 4 | 1 | 1 | 1 (with the check) | 1 (`check --sheet`) | 0 | [reel-phase5-2.jpg](agent/reel-phase5-2.jpg) |
| 3 | 49 s | 61 s | 4 | 1 | 1 | 1 (with the check) | 1 (`check --sheet`) | 0 | [reel-phase5-3.jpg](agent/reel-phase5-3.jpg) |
| **Median** | **36 s** | **47 s** | **4** | 1 | 1 | 1 | 1 | **0** | |

| Agent test | Wall time | Fixes | reel commands |
| --- | ---: | ---: | ---: |
| **reel, phase 5** (median of 3) | **36 s** | **0** | **4** |
| Remotion, phase 0 (one run) | 61 s | 0 | 2 (a render and a still) |
| reel, phase 4 (median of 3) | 102 s | 2 | 8 |
| reel, phase 3 (median of 3) | 86 s | 3 | 9 |
| reel, phase 2 (one run) | 67 s | 1 | 6 |
| reel, phase 0 (one run) | 80 s | 2 | 4 |

"Agent process" is the whole `claude -p` run, from its start (before the agent wrote `start`) to
its exit (after it wrote `end`): even counted that way, every run is at or under Remotion's
61 s. Every run took the same four commands: `reel init . --template film` (which kept the
folder's `public/poster.jpg`), `reel check intro.ts --sheet` (0 errors, 0 warnings, 0 info, and
the sheet read from the same call), one `reel still` at frame 150 to read the rating row at full
size, and `reel render` (300 frames in 0.57 to 0.72 s). No run opened the docs folder beyond a
template guide; two read nothing but `SKILL.md`. The template is close to the brief, so the
agents changed its constants (title, kicker, meta, score; one changed the accent color) and
nothing else: the time went to two or three model turns, not to placing things by eye.

**What changed for it** (phase 4's logs, `bench/agent/reel-phase4-*`): each run did a sheet and
a check twice and stopped the daemon (8 commands); two of three moved the text column to center
it on the poster by eye, and two of three centered labels in their boxes by trial and error.
Now: `reel check --sheet` prints the problems and writes the sheet in one call (with the first
frame of each problem added); `@js-stack/reel/layout` (`stack`, `row`, `centerIn`, `boxOf`)
places a block on a poster, a rating row and a label in its badge from measured sizes; the
`off-center` check (info) reports a text block beside an image that sits visibly off its middle
(it finds the 38 px that phase 4's run 3 fixed by eye, and nothing in the final sources of
phases 2 to 4); the `film` template is the brief's layout built on those; and the skill is
shorter and starts with the three commands, tells the agent not to check again after the render
or to stop the daemon. What the agents still noted, fixed in the same pull request: `reel init`
copied the template's `still.jpg` preview into the project (it no longer does). Left as they
are: the template's comments name `scene.ts` after the agent renames it, and the timings a still
prints as JSON are not explained. Sources and logs: `bench/agent/reel-phase5-{1,2,3}/`.
<!-- agent5:end -->

## More kinds of content: clips and charts (reel only)

Same machine (Apple M2, 8 cores, 16 GB), Chrome's headless shell. Two more 10 s scenes at
1080p30 in `reel/scenes/content/`, rendered by `bench/content.mjs` (median of 3, wall time,
`--no-daemon`). No other tool is measured on them.

| Scene | What it draws | Default | `--deterministic` |
| --- | --- | ---: | ---: |
| video | a 6 s clip full size, looped, with its sound, plus two copies at 2x and 0.5x (three decoders, software) | 1.76 s (170 fps) | 1.56 s (192 fps) |
| chart | a bar chart, a donut and a two-line chart growing in, values counting up | **1.06 s** (283 fps) | 1.17 s (257 fps) |

The chart scene costs about what the title scene does: its labels are text nodes and its
lines and arcs SVG rasterized as they grow. The video scene first took 3.72 s by default: the
runs of a parallel render share one page and ask for pictures in turn, and the clip's one
decoder went back to a key frame at every turn. Each clip now keeps up to 8 decoders and walks
on with the one just before the picture asked, which brought it to 1.76 s. `--deterministic` is
faster on this scene because its pages decode in separate processes at once; in one page the
decoding of three clips (and the copy of each picture to the CPU) takes turns.

## Phase 4: speed back for short videos, deterministic for any concurrency

Same machine (Apple M2, 8 cores, 16 GB), Chrome's headless shell 1259 (Chrome for Testing 160).

**What phase 3 got wrong.** Phase 3 gave each run a page of its own because encoders that share
a page did not give the same bytes twice. Digging further: an OpenH264 encoder in Chrome gives
the same bytes only as the **first encoder of a fresh renderer process**. A second encoder in the
same page, even started after the first is closed, gives other bytes (its key frame often the
same, the frames after it not), and so does a render through the daemon whose page had encoded
before: three renders of the same 60 frames through one daemon gave three different files. So
phase 3's renders were the same only from a cold start with the same `--concurrency`.

**The fix, in two modes.**

- **Default: fast.** All runs share one page, one encoder each, taking turns on the canvas
  (phase 1's way). Auto: three quarters of the logical cores, at most 8, at most one run per 2 s
  (5 for a 10 s video here: 5% faster than 4). The bytes are not promised to be the same twice.
- **`--deterministic`.** The frames are cut into fixed runs that depend on the video alone (about
  one per 5 s, at most 8), and each run is encoded in a new page that has never encoded;
  `--concurrency` is only how many such pages work at once. The same file for `--concurrency`
  1, 2 and 3, from the CLI and through a daemon whose page had drawn and encoded before (a
  browser test checks all of these, byte for byte).
- Hardware (`--hw`) is not deterministic, and `--deterministic --hw` is refused.

Blurs are now also kept on disk (`.reel/cache/blur`, by file, size, modification time and
radius): a blur gives the same bytes in every process, so the next render reads it instead of
blurring again (the first render of blur after a change still blurs: about 0.1 s more).

<!-- ten4:start -->
**The bench scenes, 10 s** (`pnpm bench:reel`, which is `bench/run.mjs --tool reel`; median of 5,
wall time from the command's start, so Node's start is in it):

| Scene | Phase 1 (3 encoders, 1 page) | Phase 3 (2 pages) | **Phase 4 default** (5 encoders, 1 page) | Phase 4 `--deterministic` (2 fresh pages) | Hardware (1 encoder) |
| --- | ---: | ---: | ---: | ---: | ---: |
| title | 0.83 s | 1.00 s | **0.83 s** | 0.96 s | 1.88 s |
| posters | 1.10 s | 1.25 s | **1.10 s** | 1.26 s | 1.92 s |
| blur | 1.15 s | 1.47 s | **1.05 s** | 1.24 s | 1.92 s |

The default is back to phase 1 (title, posters) or better (blur, by its cached blurs), and
deterministic renders are as fast as phase 3's were or faster while being deterministic for real.
Peak memory: 700 to 790 MB by default (one page), 790 to 990 MB deterministic (two pages).

**60 s at 1080p30** (the scenes in `reel/scenes/long/`, median of 3, wall time):

| Scene | Phase 3 auto (4 pages) | Phase 4 default (6 encoders, 1 page) | Phase 4 `--deterministic` (8 fresh pages, 4 at once) |
| --- | ---: | ---: | ---: |
| posters | 5.00 s | **4.22 s** | 4.51 s |
| blur | 5.14 s | **4.33 s** | 4.90 s |

A fresh page per run costs its setup again (about 250 ms, at 4 at once): deterministic is 7 to
13% slower than the default on 60 s, and still faster than phase 3.
<!-- ten4:end -->

<!-- agent4:start -->
**Agent test, phase 4.** The same brief as phases 0, 2 and 3 ("10-second intro for a film:
poster, title, rating, fade out", 1920x1080, 30 fps, the same poster), three fresh Claude agents
at the same time, each in its own folder with only the documentation (the docs site's guides and
getting started, and the package README it builds its references from) and the skill; no reel
source, no examples. Each logged every command in `LOG.md`.

| Run | Wall time | Renders | Stills | Sheets | Checks | Fixes | What was fixed | Frame at 5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | 102 s | 1 | 2 | 2 | 2 | 1 | a lighter shade over the blurred backdrop (a taste fix; no problem was reported) | [reel-phase4-1.jpg](agent/reel-phase4-1.jpg) |
| 2 | 114 s | 1 | 2 | 2 | 2 | 2 | the text column moved down to center it on the poster, labels centered in their boxes by hand; the score faded out before the final fade (`low-contrast` during the fade to black) | [reel-phase4-2.jpg](agent/reel-phase4-2.jpg) |
| 3 | 100 s | 1 | 2 | 2 | 2 | 2 | the score faded out before the final fade (`low-contrast` during the fade to black); the text block moved down to line up with the poster | [reel-phase4-3.jpg](agent/reel-phase4-3.jpg) |
| **Median** | **102 s** | 1 | 2 | 2 | 2 | **2** | | |

The median of fixes is 2, down from 3 in phase 3, and no run hit a bug the docs caused (phase 3's
`lineHeight` read as a multiplier is now in the docs and caught by `line-height-small`). Every
run rendered once, on the first try, with a final `reel check` clean. The median time, 102 s, is
a little above phase 3's 86 s; the three ran at once on one machine and read more
documentation. What the agents found, fixed in the same pull requests: two of three were warned
of `low-contrast` on dark text over a light badge during an ordinary fade to black (the check now
skips contrast while a `stage.cover` shows); two of three centered a label in a box by trial and
error (a recipe is now in the text guide and the skill, with the `shadow` fields). Left as they
are: a symbol font for stars (the docs already say symbols depend on the font) and the skill's
pointers to `examples/` and the templates, which an agent outside the repository cannot open
(`reel init --template` makes them). Sources and logs: `bench/agent/reel-phase4-{1,2,3}/`.
<!-- agent4:end -->

## Phase 3: the studio and speed

Phase 3 added `reel preview` (a studio with hot reload), parallel renders joined without
re-encoding, a measured choice between software and hardware encoding, the React adapter, and
the same pixels from every browser process. Same machine as phases 1 and 2 (Apple M2, 8 cores,
16 GB), Chrome's headless shell 1259.

**Same pixels everywhere first.** A parallel render is only right if every page draws a frame
the same way. Three things did not, and are fixed (a browser test covers each):

- Images went into the renderer's texture atlas in the order they finished decoding, which
  varies between processes; a still of the posters scene could differ from the same frame in
  another page. Images are now placed in the order they were asked for.
- `stage.image` and `stage.blur` resolved in completion order, so a scene that awaited several
  at once and then made nodes made them in a varying order. They now resolve in call order.
- The blur used a Canvas2D filter, whose output is not promised to be the same across
  processes (and differs between GPU and software rasterizers). It is now three box blurs in
  JavaScript on integers (a Gaussian to within a few percent), on a copy shrunk by up to 4x.
- Several WebCodecs encoders in one page are not deterministic with OpenH264: the encoders share
  the library's state and threads, and the same frames gave different bytes run to run (even
  read back from the GPU first). One encoder per page is: so a parallel render now runs one
  page per run, each a renderer process of its own. The same command gives the same bytes; a
  different `--concurrency` gives other bytes, as the runs (and their first key frames) move.
- The MP4 carried its creation time, so two renders of the same frames differed in a few bytes
  of the header. It now has none: the same command writes the same file (a test compares them).

**Parallel render, 60 s at 1080p30** (`bench/encode.mjs --parallel`, the 1800-frame versions of
posters and blur in `reel/scenes/long/`; median of 3; peak memory of all processes):

| Setup | posters | blur | Peak memory (posters / blur) |
| --- | ---: | ---: | ---: |
| Software, one page (one encoder) | 6.10 s (295 fps) | 7.58 s (238 fps) | 716 / 789 MB |
| Software, 2 pages | 4.85 s (371 fps) | 6.21 s (290 fps) | 993 / 1072 MB |
| **Software, auto (4 pages here, the default)** | **5.00 s (360 fps)** | **5.14 s (350 fps)** | 1426 / 1605 MB |
| Software, 4 encoders in one page (phase 1's way, not deterministic) | 4.63 s (388 fps) | 4.75 s (379 fps) | 863 / 953 MB |
| Hardware, auto (1 page) | 9.24 s (195 fps) | 9.41 s (191 fps) | 701 / 740 MB |
| Hardware, 2 pages | 9.38 s (192 fps) | 9.87 s (182 fps) | 946 / 993 MB |

The parallel render is 1.22x (posters) to 1.47x (blur) faster than one page; the runs are
joined into one MP4 without re-encoding (they share one SPS/PPS, which the render checks). Four
encoders in one page are 5 to 8% faster and lighter (one renderer process), but give different
bytes each time, so they are only an option (`--segments`). Each page adds about 220 to 280 MB. Auto
stops at half the logical cores: on posters, the drawing is light and 2 pages already keep the
encoders busy; on blur, 4 pages are 17% faster than 2. Hardware does not scale: Chrome's
VideoToolbox path holds at about 195 fps here, so its auto is 1 page.

**Software or hardware: quality** (`bench/encode.mjs --quality`): the 10 s scenes at 2, 4 and
8 Mbit/s, every 15th frame compared with the exact frame (a lossless still) by FFmpeg's PSNR and
SSIM, in BT.709:

| Scene | Bitrate | Software: PSNR, SSIM, size | Hardware: PSNR, SSIM, size |
| --- | --- | --- | --- |
| title | 2M | 50.1 dB, 0.9985, 2.4 MB | 53.3 dB, 0.9992, 1.9 MB |
| title | 4M | 53.4 dB, 0.9990, 3.0 MB | 55.3 dB, 0.9994, 2.4 MB |
| title | 8M | 54.7 dB, 0.9993, 3.5 MB | 56.5 dB, 0.9995, 2.6 MB |
| posters | 2M | 43.4 dB, 0.9897, 2.5 MB | 47.1 dB, 0.9951, 2.5 MB |
| posters | 4M | 47.3 dB, 0.9948, 4.9 MB | 50.1 dB, 0.9974, 4.9 MB |
| posters | 8M | 49.6 dB, 0.9963, 9.8 MB | 52.8 dB, 0.9982, 8.0 MB |
| blur | 2M | 33.0 dB, 0.9653, 3.2 MB | 34.8 dB, 0.9748, 2.9 MB |
| blur | 4M | 34.6 dB, 0.9772, 5.8 MB | 38.4 dB, 0.9874, 5.0 MB |
| blur | 8M | 36.9 dB, 0.9852, 7.9 MB | 46.0 dB, 0.9957, 8.9 MB |

VideoToolbox is better at every bitrate: 1.8 to 9 dB more, about what software reaches at twice
the bitrate (posters: hardware at 4M 50.1 dB, software at 8M 49.6 dB). OpenH264 is the faster
of the two by 1.9x (60 s posters: 5.0 against 9.2 s) and is deterministic. So: **software** (the
default) for speed and for files that must be the same every time (tests, caches, CI);
**hardware** when quality per byte matters more than time (an upload at a low bitrate, grain or
blur that software smears), or when the CPU is needed elsewhere (it stays nearly idle).

**Studio reload** (`bench/preview.mjs`): `reel preview` shows frame 150 of a scene, the scene
file is saved with a new background 7 times, and the studio reports the time from the file's
change to the new version's frame on screen (it rebuilds the bundle, loads it in a hidden frame,
draws the same frame and swaps). Median (min to max): **title 56 ms (54 to 62), posters 88 ms
(81 to 92), blur 92 ms (84 to 100)**. The frame stays at 150 every time. Blur took 274 ms before
its blurs were shared: the static server now keeps each blur (by file, radius and the file's
modification time), so a reload, or a second page of a render, gets the bytes the first page
made instead of blurring again.

<!-- ten:start -->
**The bench scenes, 10 s** (`bench/run.mjs --tool reel`; the table under Phase 1 now has these
rows, the other tools' rows are phase 1's: they are not installed on this machine any more, and
the disk was too tight to install them again):

| Scene | Phase 1 (3 encoders in one page) | Phase 3 (auto: 2 pages) | Phase 3, hardware (1 page) |
| --- | ---: | ---: | ---: |
| title | 0.83 s | 1.00 s | 1.91 s |
| posters | 1.10 s | 1.25 s | 1.94 s |
| blur | 1.15 s | 1.47 s | 2.12 s |

Short videos are slower than in phase 1, by 0.15 to 0.3 s: phase 1's encoders shared one page,
which is faster but gives different bytes each time (above), and a second page costs its own
setup (about 250 ms, more with blurs) that 10 s of video does not win back. Pages now start
encoding as soon as each is ready rather than all together, and a second page starts loading
with the first: that took blur from 1.59 to 1.47 s. On blur, reel is still ahead of FFrames'
fastest setup (1.75 s), by 1.19x rather than phase 1's 1.52x. For whoever does not need the
same bytes twice, `--pages 1 --segments 3` (phase 1's way) takes blur to 1.29 s; the rest of the
gap to phase 1 is the blur itself, now made in JavaScript. Stills: 80 to 91 ms warm (phase
1: 79 to 91 ms); cold 446 to 652 ms (blur's cold still makes its blurs in JavaScript: 652 ms
against 492 ms with the canvas filter).
<!-- ten:end -->

<!-- agent3:start -->
**Agent test, phase 3: three more runs.** The same brief as phases 0 and 2 ("10-second intro for
a film: poster, title, rating, fade out", 1920x1080, 30 fps, the same poster), three fresh
Claude agents at the same time, each in its own folder with only the skill (`reel add-skills`)
and the package README; no reel source, no examples. Each logged every command in `LOG.md`.

| Run | Wall time | Renders | Stills | Sheets | Checks | Fixes | What was fixed | Frame at 5 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | 86 s | 1 | 2 | 2 | 2 | 3 | the title squashed to a sliver (`lineHeight: 1.05`, read as a multiplier, is in pixels); a lone word on the tagline; a gap in the rating row | [reel-phase3-1.jpg](agent/reel-phase3-1.jpg) |
| 2 | 81 s | 1 | 2 | 2 | 3 | 1 | the text block moved down to center it on the poster (a taste fix; no problem was ever reported) | [reel-phase3-2.jpg](agent/reel-phase3-2.jpg) |
| 3 | 101 s | 1 | 3 | 3 | 3 | 5 | a lone word on the tagline; a backdrop shade too dark; five stars next to "4.5"; stars drawn over stars (`text-overlap`, `low-contrast`); a pivot so the star row scales as one | [reel-phase3-3.jpg](agent/reel-phase3-3.jpg) |
| **Median** | **86 s** | 1 | 2 | 2 | 3 | 3 | | |

Every run rendered once, and every final video passed `reel check` with no error or warning
(300 frames, checked by the agents with ffprobe and by eye). The median of 86 s is about phase
2's single run (67 s) and phase 0's (80 s); the three ran at once on one machine. Most fixes are
choices of layout made from a sheet or a still before the render, as the loop intends; one is a
real bug the docs caused (run 1's `lineHeight`), and `reel check` did not catch it. Gaps the
agents named, now in the docs and the skill: `lineHeight` is in pixels, `\n` breaks a line, a
gradient goes from `color` to `colorEnd`, a node's type is `Node`, a parent's `x`, `y` and
`scale` carry to its children, `pivotX` may go past 0 to 1. Left for later: a check for a
`lineHeight` far below the font size, a way to mark an overlap as intended, and a word on how a
folder with no `package.json` finds `@js-stack/reel` (the CLI's bundler resolves it). Sources and
logs: `bench/agent/reel-phase3-{1,2,3}/`.
<!-- agent3:end -->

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
| Scene | Tool | Encode / backend | Time to MP4 (median of the runs) | fps | Peak memory | File size | reel's best is |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| title | reel | hw (WebCodecs, VideoToolbox, 1 encoder) | 1.88 s | 159.8 | 533 MB | 2.6 MB |  |
| title | reel | sw --deterministic (WebCodecs, OpenH264, a fresh page per 5 s) | 0.95 s | 314.5 | 789 MB | 3.5 MB |  |
| title | reel | sw (WebCodecs, OpenH264, one page, an encoder per 2 s up to 3/4 of the cores) | 0.81 s | 369.3 | 697 MB | 3.5 MB |  |
| title | reel | sw, warm daemon (the render after a render: browser, page and images kept) | 0.56 s | 535.8 | 920 MB | 3.5 MB |  |
| title | remotion | sw (x264, CRF 18) | 8.05 s | 37.2 | 2328 MB | 2.7 MB | 9.9x faster |
| title | remotion | hw (VideoToolbox) | 7.54 s | 39.8 | 1796 MB | 7.5 MB | 9.3x faster |
| title | revideo | sw (ffmpeg exporter, x264) | 6.59 s | 45.5 | 1452 MB | 0.7 MB | 8.1x faster |
| title | fframes | sw (x264, CRF 18), CPU renderer | 2.32 s | 129.1 | 1750 MB | 1.3 MB | 2.9x faster |
| title | fframes | sw (x264, CRF 18), Skia on Metal | 1.86 s | 161.6 | 2501 MB | 1.3 MB | 2.3x faster |
| title | fframes | hw (VideoToolbox), Skia on Metal | 1.72 s | 174.5 | 55 MB | 2.1 MB | 2.1x faster |
| posters | reel | hw (WebCodecs, VideoToolbox, 1 encoder) | 1.91 s | 157.2 | 646 MB | 8 MB |  |
| posters | reel | sw --deterministic (WebCodecs, OpenH264, a fresh page per 5 s) | 1.24 s | 242.2 | 987 MB | 9.8 MB |  |
| posters | reel | sw (WebCodecs, OpenH264, one page, an encoder per 2 s up to 3/4 of the cores) | 1.09 s | 276.4 | 790 MB | 9.8 MB |  |
| posters | reel | sw, warm daemon (the render after a render: browser, page and images kept) | 0.81 s | 371.3 | 993 MB | 9.8 MB |  |
| posters | remotion | sw (x264, CRF 18) | 8.25 s | 36.4 | 2657 MB | 3.4 MB | 7.6x faster |
| posters | remotion | hw (VideoToolbox) | 7.61 s | 39.4 | 2148 MB | 17.6 MB | 7.0x faster |
| posters | revideo | sw (ffmpeg exporter, x264) | 12.60 s | 23.8 | 1692 MB | 0.8 MB | 11.6x faster |
| posters | fframes | sw (x264, CRF 18), CPU renderer | 5.53 s | 54.2 | 1801 MB | 2 MB | 5.1x faster |
| posters | fframes | sw (x264, CRF 18), Skia on Metal | 2.40 s | 125.1 | 2613 MB | 1.9 MB | 2.2x faster |
| posters | fframes | hw (VideoToolbox), Skia on Metal | 1.76 s | 170.6 | 212 MB | 7.1 MB | 1.6x faster |
| blur | reel | hw (WebCodecs, VideoToolbox, 1 encoder) | 1.91 s | 156.8 | 635 MB | 8.9 MB |  |
| blur | reel | sw --deterministic (WebCodecs, OpenH264, a fresh page per 5 s) | 1.22 s | 246.6 | 936 MB | 7.9 MB |  |
| blur | reel | sw (WebCodecs, OpenH264, one page, an encoder per 2 s up to 3/4 of the cores) | 1.04 s | 289.3 | 781 MB | 7.9 MB |  |
| blur | reel | sw, warm daemon (the render after a render: browser, page and images kept) | 0.76 s | 396.6 | 978 MB | 7.9 MB |  |
| blur | remotion | sw (x264, CRF 18) | 15.44 s | 19.4 | 2786 MB | 10.9 MB | 14.9x faster |
| blur | remotion | hw (VideoToolbox) | 13.38 s | 22.4 | 2325 MB | 16.3 MB | 12.9x faster |
| blur | revideo | sw (ffmpeg exporter, x264) | 17.59 s | 17.1 | 1586 MB | 4.5 MB | 17.0x faster |
| blur | fframes | sw (x264, CRF 18), CPU renderer | 15.13 s | 19.8 | 2983 MB | 7.4 MB | 14.6x faster |
| blur | fframes | sw (x264, CRF 18), Skia on Metal | 4.60 s | 65.2 | 2630 MB | 7.9 MB | 4.4x faster |
| blur | fframes | hw (VideoToolbox), Skia on Metal | 1.75 s | 171 | 142 MB | 8.1 MB | 1.7x faster |

| Scene | Tool | Still, cold | Still, warm (median of 3) |
| --- | --- | ---: | ---: |
| title | reel | 436 ms | 78 ms |
| title | remotion | 7307 ms | 2028 ms |
| title | fframes | 88 ms | 42 ms |
| posters | reel | 420 ms | 90 ms |
| posters | remotion | 6469 ms | 2079 ms |
| posters | fframes | 225 ms | 64 ms |
| blur | reel | 603 ms | 91 ms |
| blur | remotion | 6290 ms | 2157 ms |
| blur | fframes | 129 ms | 62 ms |

Machine: Apple M2 (8 cores), 16 GB, macOS 27.2.1, Node v22.23.2, Google Chrome for Testing 160.0.8195.19; reel rows of 2026-12-14.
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
