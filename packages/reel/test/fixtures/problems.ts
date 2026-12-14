// A scene with one of each problem `reel check` finds (the test checks every code is reported).
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 60,
  background: "#000000",
  audio: [{ src: "/tone.wav", from: 999 }],
  setup(stage) {
    const all = stage.node({ w: 640, h: 360, name: "all" });
    const text = (props: Parameters<typeof stage.node>[0]) => stage.node({ fontSize: 16, color: "#ffffff", ...props }, all);
    text({ name: "cut", x: 40, y: 30, w: 120, text: "A title far too long for its box" });
    text({ name: "tall", x: 40, y: 60, w: 160, h: 20, wrap: true, maxLines: 4, text: "Three lines of text in a box one line high" });
    text({ name: "wrapped", x: 220, y: 30, w: 120, maxLines: 3, text: "This one wraps with no wrap" });
    text({ name: "orphan", x: 220, y: 100, w: 100, wrap: true, text: "Hello there friend" });
    text({ name: "first", x: 400, y: 30, text: "Overlap" });
    text({ name: "second", x: 410, y: 35, text: "Overlap" });
    text({ name: "unsafe", x: 2, y: 160, text: "Edge" });
    text({ name: "small", x: 400, y: 160, fontSize: 6, text: "Tiny print" });
    text({ name: "dim", x: 400, y: 200, color: "#222222", text: "Dim on black" });
    text({ name: "missing font", x: 400, y: 240, fontFamily: "No Such Font", text: "Fallback" });
    const broken = "does-not-exist";
    stage.node({ name: "broken", x: 40, y: 250, w: 40, h: 40, src: `/${broken}.png` }, all);
    stage.node({ name: "lost", x: 5000, y: 100, w: 40, h: 40, color: "#ff0000" }, all);
    stage.node({ name: "missing", x: 100, y: 250, w: 40, h: 40, src: "/not-in-public.jpg" }, all);
    const jitter = Math.random() * 0;
    return (frame) => {
      // Frames 20 to 39 show nothing: an empty run in the middle.
      all.hidden = frame >= 20 && frame < 40;
      all.alpha = interpolate(frame, [0, 1], [1, 1]) + jitter;
    };
  },
});
