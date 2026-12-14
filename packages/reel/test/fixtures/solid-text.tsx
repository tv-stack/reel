// Texts in the Solid adapter for `reel check`: one wraps without `wrap` (text-wrapped), one is
// named and wraps on purpose; the config and the stage come from hooks, setup runs first.
import { defineSolidComposition, useStage, useVideoConfig } from "@js-stack/reel/solid";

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

export default defineSolidComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 30,
  background: "#203040",
  setup: (stage) => stage.ready(Promise.resolve()),
  component: () => <Texts />,
});
