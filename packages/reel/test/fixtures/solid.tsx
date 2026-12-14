// The Solid adapter in the browser tests: a series of two titles and a late sequence.
import { interpolate } from "@js-stack/reel";
import { defineSolidComposition, Sequence, Series, useCurrentFrame } from "@js-stack/reel/solid";

function Title(props: { text: string }) {
  const frame = useCurrentFrame();
  return (
    <text x={interpolate(frame(), [0, 10], [-200, 20])} y={60} fontSize={32} color="#ffffff">
      {props.text}
    </text>
  );
}

export default defineSolidComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#203040",
  component: () => (
    <>
      <view x={0} y={150} w={320} h={30} color="#ff6600" />
      <Series>
        <Series.Sequence durationInFrames={30}>
          <Title text="First" />
        </Series.Sequence>
        <Series.Sequence durationInFrames={30}>
          <Title text="Second" />
        </Series.Sequence>
      </Series>
      <Sequence from={40}>
        <view x={260} y={20} w={40} h={40} radius={20} color="#00ccff" />
      </Sequence>
    </>
  ),
});
