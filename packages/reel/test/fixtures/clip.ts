// A short clip for the video tests: every frame differs (its number, a bar that moves), with the
// test tone as its sound. The tests render it to public/clip.mp4 first, then play it in video.ts.
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 160,
  height: 90,
  fps: 30,
  durationInFrames: 60,
  background: "#203040",
  audio: [{ src: "/tone.wav" }],
  setup(stage) {
    const bar = stage.node({ x: 0, y: 70, w: 20, h: 20, color: "#ffcc00" });
    const label = stage.node({ x: 10, y: 10, w: 140, text: "0", fontSize: 40, color: "#ffffff" });
    return (frame) => {
      bar.x = interpolate(frame, [0, 59], [0, 140]);
      label.text = String(frame);
    };
  },
});
