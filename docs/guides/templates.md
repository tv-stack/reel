# Templates

```sh
reel init my-video --template title    # or showcase, trailer
reel init --list
```

`reel init [dir] --template <name>` writes a ready composition: `scene.ts`, its `README.md` and
anything it needs. When the folder has none, it also writes a `package.json` and a
`tsconfig.json`. Each template passes `reel check` clean. Change the text and data at the top of
`scene.ts`, then run the loop.

| Template | What |
| --- | --- |
| `title` | A title card: a kicker, a title shrunk to fit one line, a line, a subtitle, a fade to black (5 s) |
| `showcase` | Cards from `data.json` (poster or gradient, title, meta, rating) sliding in and lit in turn. The length follows the data |
| `trailer` | A product trailer cut on the beat of a music track it writes (`public/music.wav`): name, features, a number, a call to action (12 s) |

<!-- media:templates -->

`--force` writes into a folder that already has files (files with the same names are
overwritten). `reel init` into a folder with files of the same names fails with
`target-not-empty`.
