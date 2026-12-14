/** @jsxImportSource @js-stack/reel/react */
// The layout helpers from React, on props objects (the same scene as layout.ts): the boxes they
// return give each element its place.
import { centerIn, row, stack } from "@js-stack/reel/layout";
import { defineReactComposition, useStage } from "@js-stack/reel/react";

function Card() {
  const stage = useStage();
  const poster = { x: 60, y: 60, w: 160, h: 240 };
  const r = row(stage, [{ w: 60, h: 32 }, { text: "/ 10", fontSize: 20 }], { gap: 10 });
  const [badge, outOf] = r.items;
  const score = centerIn(stage, { text: "8.7", fontSize: 20 }, badge!);
  const [title, tagline, rating] = stack(
    stage,
    [{ text: "Night Train", fontSize: 40 }, { text: "One ticket. No return.", fontSize: 20 }, { w: r.w, h: r.h }],
    { x: 260, gap: [12, 16], centerOn: poster },
  ).items;
  return (
    <>
      <view name="poster" {...poster} src="/photo.jpg" fit="cover" />
      <text name="title" x={title!.x} y={title!.y} fontSize={40} color="#ffffff">Night Train</text>
      <text name="tagline" x={tagline!.x} y={tagline!.y} fontSize={20} color="#c0c8d0">One ticket. No return.</text>
      <view name="rating" x={rating!.x} y={rating!.y}>
        <view name="badge" x={badge!.x} y={badge!.y} w={60} h={32} radius={6} color="#f5c518" />
        <text name="score" x={score.x} y={score.y} fontSize={20} color="#111111">8.7</text>
        <text name="out of" x={outOf!.x} y={outOf!.y} fontSize={20} color="#ffffff">/ 10</text>
      </view>
    </>
  );
}

export default defineReactComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 30,
  background: "#101820",
  component: () => <Card />,
});
