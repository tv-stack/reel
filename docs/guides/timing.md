# Timing and sequences

Everything in reel is counted in **frames**. A video has `durationInFrames` frames, numbered
`0` to `durationInFrames - 1`. `seconds(2, fps)` turns seconds into frames (60 at 30 fps).

## `interpolate`

```ts
interpolate(frame, [0, 15, 285, 299], [0, 1, 1, 0])                      // fade in, hold, fade out
interpolate(frame, [20, 55], [0, 480], { easing: Easing.out(Easing.cubic) })
```

It maps the input piece by piece. The input range must increase, and both ranges have the same
length. Values outside the range are clamped by default; `extrapolateLeft` and
`extrapolateRight` take `"clamp"`, `"extend"` or `"identity"`.

## `Easing`

`Easing.linear`, `quad`, `cubic`, `sin`, `exp`, `circle`, `back(s)`, `bezier(x1, y1, x2, y2)`
(CSS cubic-bezier) and `ease`, with the operators `in(e)`, `out(e)` and `inOut(e)`:
`Easing.inOut(Easing.quad)`.

## `spring`

```ts
const enter = spring({ frame, fps: 30, delay: 10, config: { damping: 14 } });   // 0 to 1
title.x = interpolate(enter, [0, 1], [-400, 192]);
```

A damped spring from 0 to 1 (`from`, `to` to change), in closed form: any frame costs the same and
gives the same value. `config` takes `mass` (1), `stiffness` (100) and `damping` (10; lower
overshoots more). `delay` holds the start for that many frames, which makes a stagger easy:
`delay: 8 + i * 6` for item `i`.

## Scenes: `stage.sequence`

```ts
stage.sequence({ from: 60, durationInFrames: 90 }, (s) => {
  const caption = s.node({ x: 192, y: 900, text: "Second act", fontSize: 64, color: "#ffffff" });
  return (local) => { caption.alpha = interpolate(local, [0, 10, 80, 89], [0, 1, 1, 0]); };
});
```

A sequence's nodes show only during its run, and its pose gets the **local** frame (0 at
`from`). Sequences nest, and a nested `from` counts on its parent's local frame.

## Shots end to end: `series`

```ts
import { series } from "@js-stack/reel";

const shots = series([
  { durationInFrames: 90 },
  { durationInFrames: 120, offset: -15 },   // overlaps the shot before by 15 frames: a cross-fade
  { durationInFrames: 90, offset: -15 },
]);
shots.forEach((shot, i) => stage.sequence({ from: shot.from, durationInFrames: shot.durationInFrames }, build[i]));
```

`series` and `sequence` from the core are plain arithmetic: each returns `{ from,
durationInFrames, end, contains(f), local(f), progress(f) }`. Use them in your own code too.

## On the beat

At `bpm` beats a minute, a beat is `60 / bpm * fps` frames (18.75 at 96 bpm and 30 fps), and
`frame % beat` is the place in the current beat. The [trailer example](../examples.md) cuts and
pulses on the beat.

## Seeing the timing

`reel sheet scene.ts --every 15` labels every tile with its frame and time, and
`reel preview` scrubs frame by frame. End fades on the last frame, `durationInFrames - 1`:
`interpolate(frame, [LENGTH - 20, LENGTH - 1], [0, 1])`.
