/** @jsxImportSource @js-stack/reel/react */
// The React helpers: a loop, a frozen frame and a fade (the same scene as solid-helpers.tsx).
import { interpolate } from "@js-stack/reel";
import { defineReactComposition, Freeze, Loop, useCurrentFrame, useFade, useProgress } from "@js-stack/reel/react";

function Mover(props: { y: number }) {
  const frame = useCurrentFrame();
  return <view x={interpolate(frame, [0, 19], [0, 280])} y={props.y} w={40} h={40} color="#ffcc00" />;
}

function Bar() {
  const progress = useProgress();
  const alpha = useFade({ fadeIn: 10, fadeOut: 10 });
  return <view x={0} y={150} w={progress * 320} h={20} alpha={alpha} color="#00ccff" />;
}

export default defineReactComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#203040",
  component: () => (
    <>
      <Loop durationInFrames={20}>
        <Mover y={20} />
      </Loop>
      <Freeze frame={10}>
        <Mover y={80} />
        <Bar />
      </Freeze>
    </>
  ),
});
