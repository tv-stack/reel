/** @jsxImportSource @js-stack/reel/react */
// transitions.ts with the React components: the same parts and hand-overs, the same pixels.
import { defineReactComposition } from "@js-stack/reel/react";
import { crossfade, fade, slide, TransitionSeries, wipe } from "@js-stack/reel/react/transitions";

const Part = (props: { color: string; title: string }) => (
  <>
    <view w={320} h={180} color={props.color} />
    <text x={40} y={70} w={240} fontSize={32} color="#ffffff" textAlign="center">
      {props.title}
    </text>
  </>
);

export default defineReactComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 110,
  background: "#000000",
  component: () => (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={40} transition={fade({ durationInFrames: 10 })}>
        <Part color="#aa3333" title="One" />
      </TransitionSeries.Sequence>
      <TransitionSeries.Sequence durationInFrames={30} transition={crossfade({ durationInFrames: 10 })}>
        <Part color="#227744" title="Two" />
      </TransitionSeries.Sequence>
      <TransitionSeries.Sequence durationInFrames={30} transition={slide({ durationInFrames: 10, push: true })}>
        <Part color="#3355aa" title="Three" />
      </TransitionSeries.Sequence>
      <TransitionSeries.Sequence durationInFrames={30} transition={wipe({ durationInFrames: 10, direction: "left" })}>
        <Part color="#aa8833" title="Four" />
      </TransitionSeries.Sequence>
      <TransitionSeries.Sequence durationInFrames={20}>
        <Part color="#7733aa" title="Five" />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  ),
});
