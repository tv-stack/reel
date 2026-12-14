# Template: title

![Frame 75 of the title template](still.jpg)

A 5-second title card at 1920x1080, 30 fps: a kicker, a title that springs in from the left, an
accent line that grows under it, a subtitle that rises in, and a fade to black.

```sh
reel init my-title --template title
cd my-title
reel sheet scene.ts          # the whole timeline in one image
reel check scene.ts          # problems, with file:line and a fix
reel render scene.ts         # out/scene.mp4
```

**Change**: `TEXT` (kicker, title, subtitle) and `COLORS` at the top of `scene.ts`; the length
is `seconds(5, FPS)`.

**How it stays right**: the title is one line as wide as the title-safe area, and its font
shrinks until `stage.fit(title).fits`, so a longer title never wraps or gets cut; the line and the
subtitle are placed from the title's measured height. The subtitle wraps to at most two lines.
The fade to black is a `stage.cover`, not a parent's alpha.

## License

This template is under MIT-0 (MIT No Attribution): the files `reel init` copied into your project
are yours to change, ship and keep closed, with no notice to keep. The reel package itself is
under the AGPL-3.0 (or a commercial license); the videos you render with it are yours.
