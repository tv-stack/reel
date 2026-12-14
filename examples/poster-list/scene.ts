// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A poster list driven by data.json: one row per film (a poster drawn as a gradient with the
// film's initial, its title, genre and year, and a rating bar), the rows coming in one after the
// other. Change data.json and the video follows: the length grows with the number of films.
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import data from "./data.json";

interface Film {
  title: string;
  genre: string;
  year: number;
  rating: number;
  colors: [string, string];
}

const films = data.films as Film[];
const FPS = 30;
const SAFE_X = 192;
const ROW_H = 150;
const TOP = 250;
const STAGGER = 12;
// Every row is in after its stagger and a second; then everything holds for 3 s and fades.
const LENGTH = films.length * STAGGER + seconds(5, FPS);

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#0b0f19",
  setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: "#0b0f19", colorEnd: "#1a1f33" });
    const heading = stage.node({ name: "heading", x: SAFE_X, y: 120, text: data.heading, fontSize: 72, fontWeight: 800, color: "#ffffff" });
    const rows = films.map((film, i) => {
      const row = stage.node({ name: `row ${i + 1}`, x: SAFE_X, y: TOP + i * ROW_H, w: 1920 - 2 * SAFE_X, h: ROW_H - 20 });
      stage.node({ name: "poster", w: 88, h: 130, radius: 10, color: film.colors[0], colorEnd: film.colors[1] }, row);
      stage.node({ name: "initial", x: 0, y: 30, w: 88, text: film.title[0]!, fontSize: 56, fontWeight: 800, color: "#ffffff", textAlign: "center" }, row);
      const title = stage.node({ name: "title", x: 124, y: 18, w: 900, text: film.title, fontSize: 52, fontWeight: 700, color: "#ffffff" }, row);
      while (!stage.fit(title).fits && title.fontSize > 32) title.fontSize -= 2;
      stage.node({ name: "meta", x: 124, y: 84, text: `${film.genre} · ${film.year}`, fontSize: 32, color: "#aab3c5" }, row);
      stage.node({ name: "track", x: 1100, y: 52, w: 300, h: 14, radius: 7, color: "#2b3247" }, row);
      const bar = stage.node({ name: "bar", x: 1100, y: 52, w: 0, h: 14, radius: 7, color: film.colors[1] }, row);
      stage.node({ name: "rating", x: 1430, y: 34, text: film.rating.toFixed(1), fontSize: 44, fontWeight: 700, color: "#ffffff" }, row);
      return { row, bar, rating: film.rating };
    });
    const black = stage.cover("#000000");

    return (frame) => {
      heading.alpha = interpolate(frame, [0, 15], [0, 1]);
      rows.forEach((r, i) => {
        const start = 10 + i * STAGGER;
        const enter = spring({ frame, fps: FPS, delay: start, config: { damping: 16 } });
        r.row.x = SAFE_X + interpolate(enter, [0, 1], [120, 0]);
        r.row.alpha = interpolate(frame, [start, start + 10], [0, 1]);
        r.bar.w = interpolate(frame, [start + 10, start + 40], [0, (300 * r.rating) / 10], { easing: Easing.out(Easing.cubic) });
      });
      black.alpha = interpolate(frame, [LENGTH - 20, LENGTH - 1], [0, 1]);
    };
  },
});
