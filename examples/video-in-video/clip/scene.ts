// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// The clip the example plays inside its video, made with reel itself (tools/clip.mjs renders it
// to public/clip.mp4): 6 s of a moving gradient, a counter and a bar, with a tone on each second.
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 960,
  height: 540,
  fps: 30,
  durationInFrames: 180,
  background: "#0b3d5c",
  audio: [{ src: "/beeps.wav", volume: 0.6 }],
  setup(stage) {
    const sky = stage.node({ name: "sky", w: 960, h: 540, color: "#0b3d5c", colorEnd: "#1fa2a6" });
    const sun = stage.node({ name: "sun", x: 380, y: 140, w: 200, h: 200, radius: 100, color: "#ffd166" });
    const label = stage.node({ name: "counter", x: 60, y: 40, w: 300, text: "00:00", fontSize: 72, fontWeight: 700, color: "#ffffff" });
    const bar = stage.node({ name: "bar", x: 60, y: 470, w: 0, h: 16, radius: 8, color: "#ffffff" });
    return (frame) => {
      sky.colorEnd = frame % 60 < 30 ? "#1fa2a6" : "#2fb2b6";
      sun.y = interpolate(frame, [0, 179], [300, 80]);
      sun.x = interpolate(frame, [0, 179], [120, 640]);
      label.text = `00:${String(Math.floor(frame / 30)).padStart(2, "0")}.${String(frame % 30).padStart(2, "0")}`;
      bar.w = interpolate(frame, [0, 179], [0, 840]);
    };
  },
});
