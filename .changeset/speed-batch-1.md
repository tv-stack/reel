---
"@js-stack/reel": minor
---

`reel render` goes to the folder's warm daemon, as `still`, `sheet` and `check` do (started if none runs; `--no-daemon` renders in the process as before): a 10 s render takes about 0.56 s instead of 0.83 s. Chrome starts while the CLI loads, so cold stills and `--no-daemon` renders start 40 to 50 ms sooner. Auto concurrency uses at most 4 encoders from 20 s of video on (faster and about 90 MB less memory on 60 s). New `--content detail` (and the composition's `content: "detail"`) tunes the H.264 encoder for graphics and text: about a third of the size on titles, or sharper at the same size; deterministic too.
