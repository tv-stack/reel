# Transitions

`@js-stack/reel/transitions` plays parts of a video one after the other, each handing over to
the next with a fade (through a color), a crossfade, a slide or a wipe. A transition of `n`
frames overlaps the two parts by `n` frames.

```ts
import { defineComposition, Easing } from "@js-stack/reel";
import { crossfade, fade, slide, transitionSeries, wipe } from "@js-stack/reel/transitions";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 260,
  setup(stage) {
    transitionSeries(stage, [
      { durationInFrames: 80, build: intro, transition: fade({ durationInFrames: 20 }) },
      { durationInFrames: 80, build: facts, transition: slide({ push: true, easing: Easing.inOut(Easing.quad) }) },
      { durationInFrames: 80, build: chart, transition: wipe({ direction: "left" }) },
      { durationInFrames: 60, build: outro },
    ]);
  },
});
```

Each part's `build` is a `stage.sequence` build: it gets the part's stage and returns its pose,
whose frame is 0 at the part's start (`intro = (s) => { s.node(...); return (local) => {...} }`).
The series starts at `from` (default 0) and lasts the parts' lengths minus the transitions'.

## Kinds

| Transition | What | Options |
| --- | --- | --- |
| `fade(o)` | Out to a color over the first half, in from it over the second | `color` (black) |
| `crossfade(o)` | The next part fades in over this one | |
| `slide(o)` | The next part slides in over this one | `direction` (`left`: from the right), `push` |
| `wipe(o)` | An edge moves across and uncovers the next part | `direction` (`right`) |

Every one takes `durationInFrames` (default 20) and `easing` (default ease in and out, cubic).
There is no zoom or scale default. A transition longer than either part it joins throws.

A crossfade sets the incoming part's `alpha`, which multiplies into each of its nodes, and each
node is blended on its own: give each part a full background (its first node) and the hand-over
reads as one picture fading over the other.

## `reel check` and `reel sheet`

Texts of two parts of one series meet only while one hands over to the next, so `reel check`
does not report them against each other (`text-overlap`, `text-covered`). A fade's color counts as
a cover: the middle of a fade is not an `empty-frame`, and contrast is not judged under it. A
`reel sheet --frames` at the hand-overs shows them; in the example below they are 50, 90, 130 and
170.

## Solid and React

`<TransitionSeries>` from `@js-stack/reel/solid/transitions` or
`@js-stack/reel/react/transitions` does the same in JSX, with the same arithmetic, so the frames
are the same pixels as on the stage:

```tsx
import { crossfade, fade, TransitionSeries } from "@js-stack/reel/solid/transitions";

<TransitionSeries>
  <TransitionSeries.Sequence durationInFrames={80} transition={fade()}>
    <Intro />
  </TransitionSeries.Sequence>
  <TransitionSeries.Sequence durationInFrames={80} transition={crossfade()}>
    <Facts />
  </TransitionSeries.Sequence>
  <TransitionSeries.Sequence durationInFrames={60}>
    <Outro />
  </TransitionSeries.Sequence>
</TransitionSeries>
```

Inside a part, `useCurrentFrame()` is 0 at the part's start. `transitionTimings`, `partStyle`
and `fadeCover` are the pure functions both use, for your own components.
