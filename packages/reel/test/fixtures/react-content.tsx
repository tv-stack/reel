/** @jsxImportSource @js-stack/reel/react */
// content.ts with the React adapter: the chart and the SVG made in setup and placed with
// <StageNode>, the clip shown through `clip.at(frame)` on a <view>.
import { barChart } from "@js-stack/reel/charts";
import { defineReactComposition, StageNode, useCurrentFrame } from "@js-stack/reel/react";
import { svg } from "@js-stack/reel/svg";
import { loadVideo, type VideoClip } from "@js-stack/reel/video";
import type { Node, Stage } from "@js-stack/reel";
import { data, logo } from "./content.ts";

let chart: Node;
let mark: Node;
let clip: VideoClip;

function Clip() {
  const frame = useCurrentFrame();
  return <view x={200} y={20} w={100} h={56} hidden={frame < 10} src={clip.at(frame - 10)} />;
}

export default defineReactComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#101820",
  async setup(stage: Stage) {
    chart = barChart(stage, { x: 20, y: 20, w: 160, h: 140, data, fontSize: 16 }).node;
    clip = await loadVideo(stage, "/clip.mp4", { from: 10, muted: true });
    mark = (await svg(stage, logo, { x: 220, y: 100, w: 60, h: 60 })).node;
  },
  component: () => (
    <>
      <view x={0} y={0} w={320} h={180} color="#182430" />
      <StageNode node={chart} />
      <Clip />
      <StageNode node={mark} />
    </>
  ),
});
