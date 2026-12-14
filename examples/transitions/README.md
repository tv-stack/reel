# Transitions

Five parts in a row with `transitionSeries` from `@js-stack/reel/transitions`, each handing over
to the next with another transition: `fade` (out to black and in), `crossfade`, `slide` (with
`push`) and `wipe`. Each transition lasts 20 frames, during which the two parts overlap; the
series is 4 x 60 + 110 - 4 x 20 = 270 frames. 1920x1080, 30 fps, 9 s.

```sh
pnpm reel sheet examples/transitions/scene.ts --frames 50,90,130,170
pnpm reel check examples/transitions/scene.ts
pnpm reel render examples/transitions/scene.ts -o out/transitions.mp4
```

**Change**: `PARTS`, and each part's `transition` (`durationInFrames`, `easing`, `direction`,
`push`, `color`). In Solid or React the same series is `<TransitionSeries>` from
`@js-stack/reel/solid/transitions` or `@js-stack/reel/react/transitions`. The
[transitions guide](../../docs/guides/transitions.md) has the details.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
