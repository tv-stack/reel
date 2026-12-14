# Timing in reel

- Everything is in **frames**. `seconds(2, fps)` is 60 at 30 fps. The video has
  `durationInFrames` frames, numbered 0 to `durationInFrames - 1`.
- **`interpolate(frame, [a, b, c], [x, y, z], { easing, extrapolateLeft, extrapolateRight })`**:
  piecewise, clamped by default. Fade in and out: `interpolate(frame, [0, 15, 285, 299], [0, 1, 1, 0])`.
- **`Easing`**: `Easing.out(Easing.cubic)`, `Easing.inOut(Easing.quad)`, `Easing.bezier(...)`, `Easing.back()`.
- **`spring({ frame, fps, delay, config: { damping, stiffness, mass } })`** goes 0 to 1 (overshoots
  a little with low damping). Map it: `interpolate(spring({ frame, fps }), [0, 1], [-400, 192])`.
- **Scenes**: `stage.sequence({ from, durationInFrames }, (s) => { ...nodes on s...; return (local) => {...} })`.
  Its nodes show only in its run; `local` is 0 at `from`. Sequences nest.
- **Shots end to end**: `series([{ durationInFrames: 90 }, { durationInFrames: 120, offset: -15 }])`
  from the core returns one `{ from, durationInFrames, end }` per shot; a negative `offset`
  overlaps the previous shot (a cross-fade). Pass each to `stage.sequence`.
- **Stagger**: `spring({ frame, fps, delay: 8 + i * 6 })` for item `i`.
- **On a beat**: at `bpm`, a beat is `60 / bpm * fps` frames; `frame % beat` gives the place in it.
- Check timing with `reel sheet scene.ts --every 15` (or `--frames 0,30,60`): every tile is
  labelled with its frame and time.
- The last frame is `durationInFrames - 1`: end fades there, e.g. `[LENGTH - 20, LENGTH - 1]`.
