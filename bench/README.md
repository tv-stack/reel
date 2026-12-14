# Bench

The three scenes (1920x1080, 30 fps, 10 s) in reel and in Remotion, Revideo and FFrames, and the
runner that measures them. Results and method: [RESULTS.md](RESULTS.md).

| Folder | What |
| --- | --- |
| `reel/scenes` | The scenes in reel (part of the pnpm workspace) |
| `remotion/` | The scenes in Remotion 4.0.549 (npm) |
| `revideo/` | The scenes in Revideo 0.11.0 (npm), `render.mjs` renders one |
| `fframes/` | The scenes in FFrames 1.4.5-rc.7 (Rust), `build.sh` builds `bin/bench-fframes` |
| `assets/` | The posters and photos (made with `make-assets.sh`) |
| `agent/` | The agent test: `brief.md` (the brief), `run.mjs` (three fresh Claude agents at once: `node bench/agent/run.mjs --label phase5 --claude <binary>`), and each agent's source, log and a frame of its video |
| `run.mjs` | The runner; writes `results.json` and the table of `RESULTS.md` |
| `reel/scenes/long/` | 60 s versions of posters and blur (1800 frames), for the parallel render |
| `reel/scenes/content/` | reel only: `video.ts` (three clips of one file, looped, at three speeds), `chart.ts` (bar, donut and line charts), and `clip.ts`, the clip `video.ts` plays |
| `content.mjs` | Renders the content scenes (making the clip first, in `out/content`) by default and `--deterministic`, 3 times each; writes `content` in `results.json` |
| `encode.mjs` | reel's encoders: `--parallel` (60 s scenes at several concurrencies, software and hardware) and `--quality` (software against hardware at 2, 4 and 8 Mbit/s: PSNR and SSIM against lossless stills, with FFmpeg); writes `encode.json` |
| `preview.mjs` | The studio's reload time: edits a scene 7 times while `reel preview` shows frame 150, and reads how long each save took to show the new frame |

## Setup

```sh
pnpm install                                   # at the repo root: reel
(cd bench/remotion && npm ci)
(cd bench/revideo && PUPPETEER_SKIP_DOWNLOAD=1 npm ci)
sh bench/fframes/build.sh                      # cargo and Homebrew's x264; about 4 minutes
```

Every browser-based tool runs on one browser: `REEL_CHROME`, else Playwright's headless shell
(`npx playwright install chromium-headless-shell` if there is none). The runner passes it to
each tool, so none downloads its own.

## Run

```sh
node bench/run.mjs                             # every tool and scene, 3 runs each; about 25 minutes
node bench/run.mjs --stills                    # single-frame stills, cold and warm
node bench/run.mjs --tool reel --scene blur    # a part (both flags repeat)
node bench/run.mjs --table                     # rewrite the table from results.json
node bench/encode.mjs --parallel               # 60 s scenes, 3 runs per setup; about 15 minutes
node bench/encode.mjs --quality                # needs ffmpeg on the PATH
node bench/preview.mjs                         # writes bench/out/preview.json
```

Videos go to `bench/out/` and are deleted once measured (`--keep` keeps them).

reel's rows run with `--no-daemon` (a new process, browser and page per render), as the other
tools do. One more row, "sw, warm daemon", renders through the folder's daemon after one
unmeasured render (the browser, page and images kept, as when an agent renders again); its
memory counts the daemon. It is not counted as reel's best.
