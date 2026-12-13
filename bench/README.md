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
| `agent/` | The agent test: each agent's source, log and a frame of its video |
| `run.mjs` | The runner; writes `results.json` and the table of `RESULTS.md` |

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
```

Videos go to `bench/out/` and are deleted once measured (`--keep` keeps them).
