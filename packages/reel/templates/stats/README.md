# Template: stats

![Frame 90 of the stats template](still.jpg)

A stats video driven by `data.json`: a title with an SVG logo and three counters that count up,
then a bar chart, then a line chart and a donut. The three parts hand over with a slide (that
pushes) and a wipe, and the video fades out. 1920x1080, 30 fps, 10.7 s (three parts of 4 s, two
hand-overs of 20 frames).

```sh
reel init my-stats --template stats
cd my-stats
reel sheet scene.ts
reel check scene.ts
reel render scene.ts
```

**Change**: `data.json`: the `title`, `subtitle` and `logo` (SVG markup), the `counters`
(`label`, `value`, `suffix`), and each chart's `title` and data (`bars.data`, `trend.labels` and
`trend.series`, `share.data`). The charts size their bars, axis and legend from the data; a label
too long for its place shows in `reel check`. `PART` and `HANDOVER` at the top of `scene.ts` set
the timing.

It uses three opt-in entries: `@js-stack/reel/charts` (`barChart`, `lineChart`, `pieChart`),
`@js-stack/reel/transitions` (`transitionSeries`, `slide`, `wipe`) and `@js-stack/reel/svg`
(`svg`).

## License

This template is under MIT-0 (MIT No Attribution): the project it makes is yours, under any
license you pick, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial
license); the videos you render are yours.
