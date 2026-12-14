# Charts

`@js-stack/reel/charts` from `data.json`: a bar chart of members by region, a donut of viewing by
device, and a line chart of two series over six months. Each grows in on its own beat (`from`,
`durationInFrames`, `stagger`); the bars count their values up as they grow. 1920x1080, 30 fps,
7 s.

```sh
pnpm reel sheet examples/charts/scene.ts
pnpm reel check examples/charts/scene.ts
pnpm reel render examples/charts/scene.ts -o out/charts.mp4
```

**Change**: `data.json`. Labels and values are ordinary text nodes, so a label too long for its
bar shows in `reel check` (`text-overflow`, named like `regions label Americas`). The
[charts guide](../../docs/guides/charts.md) lists every option.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
