// Scene (b): 50 posters sliding, as bench/reel/scenes/posters.ts.
import { Img, Node, makeScene2D } from "@revideo/2d";
import { lerp } from "../lerp";

const D = 300;
const ROWS = 5;
const PER_ROW = 10;
const W = 136;
const H = 204;
const PITCH_X = 232;
const PITCH_Y = 216;
const span = PER_ROW * PITCH_X;

export default makeScene2D("posters", function* (view) {
  view.fill("#101010");
  const root = new Node({ x: -960, y: -540 });
  view.add(root);
  const rows = Array.from({ length: ROWS }, (_, r) => {
    const row = new Node({ y: 6 + r * PITCH_Y });
    for (let i = 0; i < PER_ROW; i++) {
      const n = String(r * PER_ROW + i + 1).padStart(2, "0");
      row.add(
        new Img({ x: i * PITCH_X + (PITCH_X - W) / 2, width: W, height: H, radius: 12, offset: [-1, -1], src: `/posters/${n}.jpg` }),
      );
    }
    root.add(row);
    return row;
  });
  for (let f = 0; f < D; f++) {
    rows.forEach((row, r) => {
      const dir = r % 2 === 0 ? 1 : -1;
      const from = dir > 0 ? -span + 1920 : 0;
      const to = dir > 0 ? 0 : -span + 1920;
      row.x(lerp(f, [0, D - 1], [from, to]));
    });
    yield;
  }
});
