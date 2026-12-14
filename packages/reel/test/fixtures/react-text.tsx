/** @jsxImportSource @js-stack/reel/react */
// Texts in the React adapter for `reel check` (the same scene as solid-text.tsx).
import { defineReactComposition, useStage, useVideoConfig } from "@js-stack/reel/react";

function Texts() {
  const { width } = useVideoConfig();
  const size = useStage().measure("Wide", { fontSize: 24 });
  return (
    <>
      <text x={40} y={30} w={120} fontSize={24} color="#ffffff">
        A title that wraps unasked
      </text>
      <text name="caption" wrap x={40} y={100} w={width - 80} h={70} fontSize={18} color="#ffffff">
        {`A caption ${Math.round(size.width) > 0 ? "set to wrap" : ""} over two lines on purpose`}
      </text>
    </>
  );
}

export default defineReactComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 30,
  background: "#203040",
  setup: (stage) => stage.ready(Promise.resolve()),
  component: () => <Texts />,
});
