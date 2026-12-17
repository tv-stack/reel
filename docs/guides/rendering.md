# Rendering: fast, deterministic, small, hardware

```sh
reel render scene.ts -o out/video.mp4                # fast (the default)
reel render scene.ts --deterministic                 # the same bytes on every run
reel render scene.ts --content detail               # tuned for graphics and text: smaller files
reel render scene.ts --hw                            # hardware encoder (VideoToolbox on macOS)
reel render scene.ts --no-daemon                     # in this process, without the daemon
reel render scene.ts --frames 60:120                 # frames 60 to 119
reel render scene.ts --bitrate 4M --audio-bitrate 128k
```

## Runs joined without encoding again

A render cuts the frames into runs that each start on a key frame (one every 2 s), encodes them
at once with one encoder per run, and writes the encoded frames into one MP4 in order, without
encoding them again. Every run's encoder is configured the same way, so all runs share one
stream header (SPS/PPS). The render fails with `render-failed` if they do not. The file plays
everywhere an H.264 MP4 does: frame times run from 0 one frame apart, and a test decodes every
frame of a joined file with the browser's own decoder.

## Fast (the default)

The runs share one browser page, and their encoders take turns on its canvas. `--concurrency N`
sets the number of runs. `auto` picks three quarters of the logical cores, at most 8, and at
most one run per 2 s of video; from 20 s of video on, at most 4, which is as fast there and
holds less memory. A 10 s 1080p video takes about 0.6 to 0.85 s on an M2 through the daemon,
and 0.85 to 1.1 s in a new process (`--no-daemon`), from the command to the file
([benchmark](../benchmark.md)).

## The daemon

`reel render` goes to the folder's daemon, like a still, and starts it if none runs. The daemon
keeps Chrome, the page with the composition set up, its images and the bundle, so the next
render starts encoding at once. The first render in a folder takes a little longer (it starts
the daemon, some 30 to 80 ms more); every later one saves the browser's start, about 0.25 s.
`--no-daemon` renders in the command's own process, which starts Chrome before it loads the rest
of the command. A deterministic render gives the same bytes either way: its runs are encoded in
fresh pages.

The catch: encoders that share a renderer process do not give the same bytes twice. Two renders
of the same frames look the same but differ in a few bits.

## Deterministic: `--deterministic`

The same bytes on every run, on the same machine and browser, whatever `--concurrency`, through
the daemon or not. In Chrome, an OpenH264 encoder gives the same bytes only when it is the first
encoder of a fresh renderer process. So `--deterministic` works like this:

1. It cuts fixed runs that depend on the video alone: about one per 5 s, at most 8.
2. It encodes each run in a new page that has never encoded.
3. `--concurrency` only says how many of those pages work at once. `auto` is half the logical
   cores, at most 8, one per 1.5 GB of memory, and at most one per 5 s of video.

Each page sets the composition up again, so a deterministic render is a little slower on short
videos (0.96 against 0.83 s for the 10 s title scene) and 7 to 13% slower on 60 s. Use it for
tests, caches and CI, where a file must not change unless its frames do. It works because frames
never depend on how they were reached, and images and blurs reach the GPU in a fixed order, so
every page draws the same pixels.

## Small files: `--content detail`

`--content detail` (or `content: "detail"` in the composition) tunes the software encoder for
graphics and text, with Chrome's screen-content mode of OpenH264, instead of camera-like motion.
Against a 60 Mbit/s reference, on an M2:

| 10 s scene | `default` | `detail` | `default` at `detail`'s size |
| --- | --- | --- | --- |
| Title (text, flat colors) | 3.5 MB, 55.8 dB | 1.2 MB, 49.2 dB | 1.2 MB, 45.2 dB |
| Posters (images moving) | 9.8 MB, 51.1 dB | 3.4 MB, 46.1 dB | 3.3 MB, 45.7 dB |
| Blur (full-screen blurred photos) | 7.9 MB, 36.9 dB | 5.3 MB, 40.5 dB | 6.1 MB, 34.4 dB |

- Files about a third of the size on titles and moving images, and sharper at the same size.
- `--bitrate` is mostly ignored on simple scenes: the encoder holds a quality there, not a
  bitrate. Busy scenes still follow it.
- Moving images encode at the same speed, titles about 10% slower, full-screen blurs and photos
  30 to 40% slower.
- `--deterministic` still gives the same bytes on every run.

Use it for motion graphics, titles, charts and slides when the file size matters. Keep the
default for videos made mostly of footage.

## Other files: WebM, GIF, PNG frames

`-o` says what to write:

```sh
reel render scene.ts -o out/video.webm             # VP9 and Opus; transparent where the background is
reel render scene.ts -o out/video.gif --fps 12     # an animated GIF that loops (640 px wide at most)
reel render scene.ts -o out/frames/ --scale 50%    # one PNG per frame: frame-00000.png, ...
reel render scene.ts -o out/small.mp4 --quality low
```

- **WebM** is encoded in software (VP9). A composition with a transparent `background`
  (`"#00000000"`, `"transparent"`) keeps its transparency: each frame carries its alpha as a second
  picture, which browsers play over the page. `--no-alpha` drops it.
- **GIF** picks frames at `--fps` (default 15) with delays that add up to the video's length, and
  gives each frame its own palette. `--quality` sets the colors (low 32, medium 64, high 128, max 256).
  A GIF has no sound.
- **PNG frames** are RGBA, numbered by their frame in the video. A render removes the folder's
  older `frame-*.png` files first and leaves the others.
- **`--quality`** (`low`, `medium`, `high`, `max`) sets an MP4's or WebM's bitrate from the picture's
  size (`high` is about 8 Mbit/s at 1080p30, like the default); `--bitrate` wins over it.

The studio's Export dialog makes the same files, each from its own tab.

## Software or hardware

| | Software (default) | Hardware (`--hw`) |
| --- | --- | --- |
| Speed (1080p30, M2) | 240 to 300 fps with one encoder, 350 to 450 fps with several | About 195 fps, whatever the concurrency |
| Quality at the same bitrate | Lower: 1.8 to 9 dB PSNR below hardware | Higher: the same quality at about half the bitrate |
| CPU | Every core | Nearly idle |
| Deterministic | With `--deterministic` | **Never**: `--deterministic --hw` is refused |

Use the software encoder for speed, and with `--deterministic` for files that must match. Use
`--hw` when quality per byte matters more than time (an upload at a low bitrate), when the CPU
is needed for something else, or on a machine with few cores. Hardware `auto` concurrency is 1:
the GPU's media engine is shared, so more encoders only queue on it.

## Reading the result

`reel render` prints the frames, the time and how many runs were encoded at once. `--json` adds
the report (`frames`, `width`, `height`, `codec`, `audio`, `pages`, `deterministic`, `content`) and the time
of each step.

## Caches

The bundle is kept in `.reel/cache/` until a source file changes. Blurs (`stage.blur`,
`stage.variableBlur`) are kept in `.reel/cache/blur`, by file, size, modification time and
radius. A blur gives the same bytes in every process, so the next render reads it instead of
blurring again.
