# Solid and React

The stage API is the core. The same scene can be written as JSX of the renderer's `<view>` and
`<text>` elements, with Solid 2 or React 19. Both adapters draw the same pixels (a test compares
them), and the core never imports them.

## Solid: `@js-stack/reel/solid`

```tsx
import { interpolate, spring } from "@js-stack/reel";
import { defineSolidComposition, Sequence, Series, useCurrentFrame, useVideoConfig } from "@js-stack/reel/solid";

function Title(props: { text: string }) {
  const frame = useCurrentFrame();          // a signal: call it
  const { fps } = useVideoConfig();
  return (
    <text x={interpolate(spring({ frame: frame(), fps }), [0, 1], [-600, 80])} y={120}
          fontSize={64} color="#ffffff">{props.text}</text>
  );
}

export default defineSolidComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 90,
  component: () => (
    <Series>
      <Series.Sequence durationInFrames={45}><Title text="First" /></Series.Sequence>
      <Series.Sequence durationInFrames={45}><Title text="Second" /></Series.Sequence>
    </Series>
  ),
});
```

Install the optional peers `solid-js`, `@solidjs/universal` and `@solidjs/compiler`. In
`tsconfig.json`, set `"jsx": "preserve"` and `"jsxImportSource": "@js-stack/reel/solid"`.

## React: `@js-stack/reel/react`

```tsx
/** @jsxImportSource @js-stack/reel/react */
import { interpolate, spring } from "@js-stack/reel";
import { defineReactComposition, Series, useCurrentFrame, useVideoConfig } from "@js-stack/reel/react";

function Title(props: { text: string }) {
  const frame = useCurrentFrame();          // a number
  const { fps } = useVideoConfig();
  return (
    <text x={interpolate(spring({ frame, fps }), [0, 1], [-600, 80])} y={120}
          fontSize={64} color="#ffffff">{props.text}</text>
  );
}

export default defineReactComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 90,
  component: () => (
    <Series>
      <Series.Sequence durationInFrames={45}><Title text="First" /></Series.Sequence>
      <Series.Sequence durationInFrames={45}><Title text="Second" /></Series.Sequence>
    </Series>
  ),
});
```

Install the optional peers `react` and `react-reconciler`. In `tsconfig.json`, set
`"jsx": "react-jsx"` and `"jsxImportSource": "@js-stack/reel/react"`, or put the
`@jsxImportSource` comment at the top of the file. Every frame renders the tree again and commits
it synchronously before the frame is drawn. Effects run after the commit and must not change
what a frame shows.

## What both have

| Export | What |
| --- | --- |
| `define…Composition({ ...config, component, setup? })` | A composition drawn by `component`. `setup(stage)` (optional, may be async) runs first: load fonts, make blurs |
| `useCurrentFrame()` | The frame: 0 at the start of the video, or of the enclosing `<Sequence>`. Solid: a signal; React: a number |
| `useVideoConfig()`, `useStage()` | The composition's config; the stage (to `measure`, `blur`, `ready`) |
| `<Sequence from? durationInFrames?>` | Shows its children during its run, with the frame counted from 0 inside it |
| `<Series>`, `<Series.Sequence durationInFrames offset?>` | Parts one after the other; a negative `offset` overlaps the part before |
| `<Loop durationInFrames>`, `<Freeze frame>` | Repeats its children's first frames; holds them on one frame |
| `useProgress()`, `useFade({ fadeIn?, fadeOut? })` | 0 to 1 through the current sequence; an alpha that fades in and out |

## Which JSX a file uses

The CLI picks React or Solid for each `.tsx`/`.jsx` file from its imports (`@js-stack/reel/react`
or `react`; `@js-stack/reel/solid` or `solid-js`) or from a `@jsxImportSource` comment. A file
that names neither follows the entry.

## Texts in JSX

JSX texts are checked like the stage's. A JSX `<text>` with a `w` wraps (the renderer's default
for JSX), and `reel check` reports `text-wrapped` unless it has `wrap`. Set `wrap` on a text that
should wrap, or `maxLines={1}` on one that should not. `name` and `allowOverlap` work as props.

See [react-intro and solid-intro](../examples.md): the same video in both.
