// A scene with one of each problem `reel check` finds (the test checks every code is reported).
import { defineComposition, interpolate } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 60,
  background: "#000000",
  audio: [{ src: "/tone.wav", from: 999 }],
  async setup(stage) {
    const all = stage.node({ w: 640, h: 360, name: "all" });
    // A poster with two lines left of it, placed by eye: their middle is about 25 px above its middle.
    stage.node({ name: "poster", x: 556, y: 60, w: 52, h: 120, src: "/photo.jpg", fit: "cover" }, all);
    const text = (props: Parameters<typeof stage.node>[0]) => stage.node({ fontSize: 16, color: "#ffffff", ...props }, all);
    text({ name: "plot", x: 480, y: 75, text: "Plot" });
    text({ name: "cast", x: 480, y: 95, text: "Cast" });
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
    text({ name: "squashed", x: 220, y: 170, w: 140, wrap: true, lineHeight: 1.1, text: "Two lines squashed together" });
    text({ name: "heading", x: 400, y: 280, text: "Heading" });
    // A card under the heading that covers it once it scales up (around its center).
    const card = stage.node({ name: "card", x: 400, y: 310, w: 60, h: 30, color: "#3355ff" }, all);
    text({ name: "badge", x: 220, y: 220, text: "Badge" });
    stage.node({ name: "sticker", x: 220, y: 222, w: 50, h: 12, color: "#ff3355", allowOverlap: true }, all);
    const broken = "does-not-exist";
    stage.node({ name: "broken", x: 40, y: 250, w: 40, h: 40, src: `/${broken}.png` }, all);
    stage.node({ name: "lost", x: 5000, y: 100, w: 40, h: 40, color: "#ff0000" }, all);
    stage.node({ name: "missing", x: 100, y: 250, w: 40, h: 40, src: "/not-in-public.jpg" }, all);
    const jitter = Math.random() * 0;
    // A clip of 2 s at twice its speed: it has no new picture after frame 29, but stays shown.
    await video(stage, "/clip.mp4", { x: 560, y: 300, w: 64, h: 36, name: "ended clip", playbackRate: 2, muted: true }, all);
    return (frame) => {
      // Frames 20 to 39 show nothing: an empty run in the middle.
      all.hidden = frame >= 20 && frame < 40;
      all.alpha = interpolate(frame, [0, 1], [1, 1]) + jitter;
      card.scale = interpolate(frame, [0, 59], [1, 2.5]);
    };
  },
});
