/** @jsxImportSource @js-stack/reel/solid */
// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// The same 6-second intro as ../react-intro, written in Solid: a title that springs in, then
// three features one after the other (<Series>), each fading in and out (useFade).
import { interpolate, spring } from "@js-stack/reel";
import { defineSolidComposition, Series, useCurrentFrame, useFade, useVideoConfig } from "@js-stack/reel/solid";

const FEATURES = ["Stills in under 0.1 s", "Problems with file:line", "MP4 from WebCodecs"];
const SAFE_X = 192;

function Title() {
  const frame = useCurrentFrame(); // a signal: call it
  const { fps } = useVideoConfig();
  const enter = () => spring({ frame: frame(), fps, config: { damping: 14 } });
  return (
    <text name="title" x={interpolate(enter(), [0, 1], [SAFE_X - 160, SAFE_X])} y={300} w={1536} maxLines={1}
      alpha={interpolate(frame(), [0, 12], [0, 1])} fontSize={120} fontWeight={800} color="#ffffff">
      Made with Solid
    </text>
  );
}

function Feature(props: { text: string }) {
  const alpha = useFade({ fadeIn: 10, fadeOut: 10 });
  const frame = useCurrentFrame(); // a signal: call it
  return (
    <view name="feature" x={SAFE_X} y={560 + interpolate(frame(), [0, 12], [24, 0], { extrapolateRight: "clamp" })} alpha={alpha()}>
      <view name="dot" y={22} w={28} h={28} radius={14} color="#4f88c6" />
      <text name="feature text" x={56} w={1400} maxLines={1} fontSize={64} color="#d8e2f0">{props.text}</text>
    </view>
  );
}

export default defineSolidComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 180,
  background: "#0f1720",
  component: () => (
    <>
      <Title />
      <Series>
        {FEATURES.map((text, i) => (
          <Series.Sequence durationInFrames={50} offset={i === 0 ? 20 : 0}>
            <Feature text={text} />
          </Series.Sequence>
        ))}
      </Series>
    </>
  ),
});
