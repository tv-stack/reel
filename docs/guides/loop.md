# Still, sheet and check

Write, look, check, and render last. Each look is cheap, so look at every change.

## `reel check --sheet`: the whole loop in one call

```sh
reel check scene.ts --sheet                 # problems, and out/scene-sheet.jpg
reel check scene.ts --sheet -o look.jpg --guides --json
```

It checks the video and draws the contact sheet from the same page: 12 frames spread over the
checked range, plus the first frame of each error and warning, so the tile of a problem is in
the image. The sheet's flags (`--count`, `--every`, `--columns`, `--tile-width`, `--guides`)
apply, and `--json` adds `sheet: { output, frames, problemFrames }` to the report. On a 10 s
video it takes 0.4 to 0.6 s warm. Run it after writing and after each fix; then render.

## `reel sheet`: the whole timeline in one image

```sh
reel sheet scene.ts                      # 12 frames spread over the video, first and last in
reel sheet scene.ts --every 15           # one frame every 15
reel sheet scene.ts --frames 0,45,90     # these frames
reel sheet scene.ts --frames 60:120      # 12 frames between 60 and 119
reel sheet scene.ts --guides             # the 90% title-safe box on each tile
```

Each tile is labelled with its frame number and time (`#90 3.00s`). A warm sheet of 12 frames
takes 80 to 90 ms: 12 frames are drawn and copied, scaled, into one canvas, and only that canvas
is encoded (JPEG by default; `-o sheet.png` for PNG). `--columns` and `--tile-width` change the
grid.

## `reel still`: one frame at full size

```sh
reel still scene.ts --frame 120 -o out/f120.png   # .png, .jpg or .webp
reel still scene.ts --frame 120 --watch           # again on every save
```

Use a still to read details: a title's letters, a contrast, a pixel-exact alignment. A text
that does not fit prints `reel: warning: ...` once per node.

## `reel check`: problems, with their place and a fix

```sh
reel check scene.ts            # readable
reel check scene.ts --json     # the whole report, to parse
reel check scene.ts --strict   # warnings fail too
```

The check reads the source and draws every fifth frame (6 a second at 30 fps, and the last
one), then reports each problem with:

- a stable `code` and a `severity`;
- the frames it was seen at;
- the element: its `path` of names (give nodes a `name`) and the `file:line` that made it;
- a `suggestion`.

```
error    text-overflow  frames 0-299  [intro > title]  scene.ts:14
  text "THE SALT ORCHARD" is 1210 px wide on one line, its box 1000 px: it is cut with an ellipsis
  fix: Set wrap: true (with room below for the lines), a w of at least 1210, or a smaller fontSize.
```

It exits with 1 when there is an error. What it finds: text cut or too tall; text that wraps
without `wrap`; texts on top of each other; an image or box that covers a text, even only while
it scales; text outside the title-safe area, too small or low in contrast; `lineHeight` used as
a multiplier; missing fonts and files; elements never on screen; empty frames; audio past the
end; clocks and `Math.random()` in the source; a text block beside an image that sits visibly
off its middle (`off-center`, see [Layout](layout.md)). Every code is in the
[CLI reference](../reference/cli.md#check-codes).

**Intended overlaps.** A sticker on a title, or a frame around a caption, is meant to sit on a
text. Set `allowOverlap: true` on the node (or a parent; in JSX, the prop) and `text-overlap`
and `text-covered` leave it out.

## `--watch` and `--json`

`--watch` (still, sheet, check) runs again whenever a file under the entry's folder or its public
folder changes. `--json` on any command prints the result with `"ok": true`, or
`{ "ok": false, "error": { "code", "message", "hint", "file", "line" } }`.

## The daemon

Stills, sheets, checks and renders go to a daemon for the current folder over a Unix socket; the
first one starts it. It keeps the browser, the page, the GL context, the decoded images and the
bundle, so a render skips the browser's start (a 10 s video at 1080p: about 0.6 s, against
0.85 s in a new process). It rebundles when a source file changes and exits after 10 idle
minutes (`--idle`). If a still looks stale, run `reel stop` and try again. `--no-daemon` runs
the command in its own process. The daemon's log is `.reel/daemon.log`.
