# Templates

```sh
reel init my-video --template film     # or title, showcase, trailer, stats
reel init --list
```

`reel init [dir] --template <name>` writes a ready composition: `scene.ts`, its `README.md` and
anything it needs. When the folder has none, it also writes a `package.json` and a
`tsconfig.json`. Each template passes `reel check` clean. Change the text and data at the top of
`scene.ts`, then run the loop.

| Template | What |
| --- | --- |
| `film` | A film intro: a blurred copy of the poster behind it, the poster, a text block centered on it with [layout](layout.md) (kicker, title, meta, a rating badge, a certificate), a fade to black (10 s). Uses `public/poster.jpg` |
| `title` | A title card: a kicker, a title shrunk to fit one line, a line, a subtitle, a fade to black (5 s) |
| `showcase` | Cards from `data.json` (poster or gradient, title, meta, rating) sliding in and lit in turn. The length follows the data |
| `trailer` | A product trailer cut on the beat of a music track it writes (`public/music.wav`): name, features, a number, a call to action (12 s) |
| `stats` | A stats video from `data.json`: a title with an SVG logo and counters, a bar chart, a line chart and a donut, joined by a slide and a wipe (10.7 s) |

<!-- media:templates -->

A file the folder already has under `public/` is kept: put your poster at `public/poster.jpg`
before `reel init --template film`, and the template uses it (without one, a placeholder).

`--force` writes into a folder that already has files (files with the same names are
overwritten). `reel init` into a folder with files of the same names fails with
`target-not-empty`.
