# Template: film

![Frame 150 of the film template](still.jpg)

A 10-second film intro at 1920x1080, 30 fps: a blurred copy of the poster fills the picture, the
poster springs up on the left, a text block (kicker, title, meta line, a rating badge and a
certificate) rises in part by part beside it, and the picture fades to black.

```sh
mkdir my-intro && cp poster.jpg my-intro/public/poster.jpg   # your poster (any 2:3 picture)
reel init my-intro --template film                           # keeps your public/poster.jpg
cd my-intro
reel check scene.ts --sheet    # problems and the whole timeline (out/scene-sheet.jpg) in one call
reel render scene.ts           # out/scene.mp4
```

Without a poster, `reel init` puts a placeholder at `public/poster.jpg`.

**Change**: `FILM` (kicker, title, meta, score, certificate), `POSTER` and `COLORS` at the top of
`scene.ts`; the length is `seconds(10, FPS)`, the fade the last 30 frames.

**How it stays right**: the title is one line as wide as the column, and its font shrinks until
`stage.fit(title).fits`. Nothing is placed by eye: `stack` from `@js-stack/reel/layout` centers
the text block on the poster from the measured heights, `row` lines up the rating row, and
`centerIn` puts the score in its badge and the certificate in its frame. Each part rises 30 px to
its place, so `reel check` judges it where it rests. The fade to black is a `stage.cover`.

## License

This template is under MIT-0 (MIT No Attribution): the files `reel init` copied into your project
are yours to change, ship and keep closed, with no notice to keep. The reel package itself is
under the AGPL-3.0 (or a commercial license); the videos you render with it are yours.
