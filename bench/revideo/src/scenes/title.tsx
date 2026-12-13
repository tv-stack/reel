// Scene (a): the same moves as bench/reel/scenes/title.ts. Each frame is set from its number.
import { Gradient, Node, Rect, Txt, makeScene2D } from "@revideo/2d";
import { lerp, outCubic, outQuad, spring } from "../lerp";

const D = 300;
const FPS = 30;
const fontFamily = "Helvetica, Arial, sans-serif";

export default makeScene2D("title", function* (view) {
  view.fill("#0b0d17");
  const root = new Node({ x: -960, y: -540 });
  view.add(root);
  const gradient = new Gradient({
    from: [0, 0],
    to: [0, 1080],
    stops: [
      { offset: 0, color: "#141a33" },
      { offset: 1, color: "#3a1030" },
    ],
  });
  const bg = new Rect({ width: 1920, height: 1080, offset: [-1, -1], fill: gradient });
  const bar = new Rect({ x: 160, y: 500, width: 0, height: 8, radius: 4, offset: [-1, -1], fill: "#f5c518" });
  const title = new Txt({ y: 330, offset: [-1, -1], text: "THE LAST LIGHTHOUSE", fontFamily, fontSize: 128, fontWeight: 800, fill: "#ffffff" });
  const subtitle = new Txt({ x: 160, offset: [-1, -1], text: "A film about the sea, the dark and the people who keep watch", fontFamily, fontSize: 44, fill: "#c9cbe0" });
  const ticker = new Txt({ y: 940, offset: [-1, -1], text: "IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026", fontFamily, fontSize: 36, fill: "#8088b0" });
  root.add([bg, bar, title, subtitle, ticker]);
  for (let f = 0; f < D; f++) {
    const enter = spring(f, FPS, 14);
    const out = lerp(f, [D - 30, D - 1], [1, 0]);
    title.x(-1400 + (160 + 1400) * enter);
    title.scale(lerp(f, [0, D], [1, 1.06]));
    bar.width(lerp(f, [15, 45], [0, 640], outCubic));
    subtitle.opacity(Math.min(lerp(f, [30, 60], [0, 1]), out));
    subtitle.y(lerp(f, [30, 60], [580, 540], outQuad));
    ticker.x(lerp(f, [0, D], [1920, -1400]));
    bg.opacity(out);
    title.opacity(out);
    bar.opacity(out);
    ticker.opacity(out);
    yield;
  }
});
