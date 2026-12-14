# Rendering: fast, deterministic, hardware

```sh
reel render scene.ts -o out/video.mp4                # fast (the default)
reel render scene.ts --deterministic                 # the same bytes on every run
reel render scene.ts --hw                            # hardware encoder (VideoToolbox on macOS)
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
most one run per 2 s of video. A 10 s 1080p video takes 0.8 to 1.1 s on an M2, from the command
to the file ([benchmark](../benchmark.md)).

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
the report (`frames`, `width`, `height`, `codec`, `audio`, `pages`, `deterministic`) and the time
of each step.

## Caches

The bundle is kept in `.reel/cache/` until a source file changes. Blurs (`stage.blur`,
`stage.variableBlur`) are kept in `.reel/cache/blur`, by file, size, modification time and
radius. A blur gives the same bytes in every process, so the next render reads it instead of
blurring again.
