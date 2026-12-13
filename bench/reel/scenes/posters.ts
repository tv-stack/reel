// Scene (b): 50 posters sliding. 5 rows of 10, rows slide in turn left and right.
import { defineComposition, interpolate } from "@js-stack/reel";

const ROWS = 5;
const PER_ROW = 10;
const W = 136;
const H = 204;
const PITCH_X = 232;
const PITCH_Y = 216;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#101010",
  setup(stage) {
    const { durationInFrames } = stage.config;
    const rows = Array.from({ length: ROWS }, (_, r) => {
      const row = stage.node({ y: 6 + r * PITCH_Y });
      for (let i = 0; i < PER_ROW; i++) {
        const n = r * PER_ROW + i + 1;
        stage.node(
          { x: i * PITCH_X + (PITCH_X - W) / 2, w: W, h: H, radius: 12, color: "#2a2a2a", src: `/posters/${String(n).padStart(2, "0")}.jpg` },
          row,
        );
      }
      return row;
    });
    const span = PER_ROW * PITCH_X;
    return (frame) => {
      rows.forEach((row, r) => {
        const dir = r % 2 === 0 ? 1 : -1;
        const from = dir > 0 ? -span + 1920 : 0;
        const to = dir > 0 ? 0 : -span + 1920;
        row.x = interpolate(frame, [0, durationInFrames - 1], [from, to]);
      });
    };
  },
});
