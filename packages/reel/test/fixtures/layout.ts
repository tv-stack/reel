// The layout helpers on the stage: a text block centered on a poster (stack), a rating row
// (row) and a score centered in its badge (centerIn). solid-layout.tsx and react-layout.tsx draw
// the same scene from props objects; the test compares the pixels and expects a clean check.
import { defineComposition } from "@js-stack/reel";
import { centerIn, row, stack } from "@js-stack/reel/layout";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 30,
  background: "#101820",
  setup(stage) {
    const poster = stage.node({ name: "poster", x: 60, y: 60, w: 160, h: 240, src: "/photo.jpg", fit: "cover" });
    const title = stage.node({ name: "title", text: "Night Train", fontSize: 40, color: "#ffffff" });
    const tagline = stage.node({ name: "tagline", text: "One ticket. No return.", fontSize: 20, color: "#c0c8d0" });
    const rating = stage.node({ name: "rating" });
    const badge = stage.node({ name: "badge", w: 60, h: 32, radius: 6, color: "#f5c518" }, rating);
    const score = stage.node({ name: "score", text: "8.7", fontSize: 20, color: "#111111" }, rating);
    const outOf = stage.node({ name: "out of", text: "/ 10", fontSize: 20, color: "#ffffff" }, rating);
    row(stage, [badge, outOf], { gap: 10 });
    centerIn(stage, score, badge);
    stack(stage, [title, tagline, rating], { x: 260, gap: [12, 16], centerOn: poster });
  },
});
