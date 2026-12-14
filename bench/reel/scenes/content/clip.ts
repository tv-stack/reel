// The clip the video scene plays, made with reel by bench/content.mjs (to
// bench/out/content/public/clip.mp4; no video is kept in the repository): 6 s at 960x540, a
// moving gradient, a sun, a counter and a bar, with a tone on each second.
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 960,
  height: 540,
  fps: 30,
  durationInFrames: 180,
  background: "#0b3d5c",
  audio: [{ src: "/beeps.wav", volume: 0.6 }],
  setup(stage) {
    const sky = stage.node({ w: 960, h: 540, color: "#0b3d5c", colorEnd: "#1fa2a6" });
    const sun = stage.node({ w: 200, h: 200, radius: 100, color: "#ffd166" });
    const label = stage.node({ x: 60, y: 40, w: 300, text: "00:00", fontSize: 72, fontWeight: 700, color: "#ffffff" });
    const bar = stage.node({ x: 60, y: 470, w: 0, h: 16, radius: 8, color: "#ffffff" });
    return (frame) => {
      sky.colorEnd = frame % 60 < 30 ? "#1fa2a6" : "#2fb2b6";
      sun.y = interpolate(frame, [0, 179], [300, 80]);
      sun.x = interpolate(frame, [0, 179], [120, 640]);
      label.text = `00:${String(Math.floor(frame / 30)).padStart(2, "0")}.${String(frame % 30).padStart(2, "0")}`;
      bar.w = interpolate(frame, [0, 179], [0, 840]);
    };
  },
});
