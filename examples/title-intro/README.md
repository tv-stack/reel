# Title intro

A 6-second title card on the stage API: a kicker, a title that springs in from the left, an
accent line that draws itself, a subtitle that rises in, and a fade to black with
`stage.cover`. 1920x1080, 30 fps, no assets.

```sh
pnpm reel still examples/title-intro/scene.ts --frame 60
pnpm reel check examples/title-intro/scene.ts
pnpm reel render examples/title-intro/scene.ts -o out/title-intro.mp4
```

**Change**: the input props (`props`: kicker, title, subtitle, accent; or the Inputs panel of `reel studio`) and `COLORS` at the top. The title shrinks until it fits on one line
(`stage.fit`), and the line and subtitle are placed under its real height, so a longer title
never runs into them.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
