# SVG and shapes

`@js-stack/reel/svg` on the stage: a logo from an SVG string that pops in and zooms (it is
rasterized again at the size it is drawn, so it stays sharp), and vector shapes that draw
themselves with `progress`: a ring (`circle`), a rule (`line`), a wave and a check mark (`path`).
1920x1080, 30 fps, 6 s, no files.

```sh
pnpm reel sheet examples/svg-shapes/scene.ts
pnpm reel check examples/svg-shapes/scene.ts
pnpm reel render examples/svg-shapes/scene.ts -o out/svg-shapes.mp4
```

**Change**: `LOGO` (any SVG markup, or a file: `svg(stage, "/logo.svg", ...)` with the file in
`public/`), and each shape's `d`, `stroke`, `strokeWidth`, `fill`. The
[SVG guide](../../docs/guides/svg.md) has the details.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
