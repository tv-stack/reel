// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A list showcase from data.json: a heading, then the cards slide in one after another and each
// is lit in turn. Add or remove items in data.json: the length and layout follow. An item can
// have "image": "/posters/x.jpg" (a file in public/) in place of its colors.
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import data from "./data.json";

interface Item {
  title: string;
  meta: string;
  rating: number;
  colors: [string, string];
  image?: string;
}

const FPS = 30;
const items = data.items as Item[];
const INTRO = seconds(1, FPS);
const PER_ITEM = seconds(1.5, FPS);
const OUTRO = seconds(1, FPS);
const LENGTH = INTRO + items.length * PER_ITEM + OUTRO;

// The cards share the title-safe width (1920 - 2 * 192), with a gap between them.
const SAFE_X = 192;
const GAP = 40;
const CARD_W = Math.min(360, Math.floor((1920 - 2 * SAFE_X - GAP * (items.length - 1)) / items.length));
const POSTER_H = Math.round(CARD_W * 1.5);
const ROW_X = Math.round((1920 - (CARD_W * items.length + GAP * (items.length - 1))) / 2);
const ROW_Y = 290;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#0d0f14",
  setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: "#0d0f14", colorEnd: "#1a1f2b" });
    const heading = stage.node({ name: "heading", x: SAFE_X, y: 140, text: data.heading, fontSize: 72, fontWeight: 800, color: "#ffffff" });
    const cards = items.map((item, i) => {
      const card = stage.node({ name: `card ${i + 1}`, x: ROW_X + i * (CARD_W + GAP), y: ROW_Y, w: CARD_W, h: POSTER_H + 150 });
      const poster = stage.node(
        item.image
          ? { name: "poster", w: CARD_W, h: POSTER_H, radius: 16, src: item.image, fit: "cover" }
          : { name: "poster", w: CARD_W, h: POSTER_H, radius: 16, color: item.colors[0], colorEnd: item.colors[1] },
        card,
      );
      const glow = stage.node({ name: "ring", x: -6, y: -6, w: CARD_W + 12, h: POSTER_H + 12, radius: 20, border: { width: 6, color: "#ffd166" }, alpha: 0 }, card);
      const title = stage.node({ name: "title", y: POSTER_H + 20, w: CARD_W, text: item.title, fontSize: 36, fontWeight: 700, color: "#ffffff" }, card);
      // A long title shrinks to fit its card rather than being cut.
      while (!stage.fit(title).fits && title.fontSize > 24) title.fontSize -= 2;
      stage.node({ name: "meta", y: POSTER_H + 70, w: CARD_W, text: item.meta, fontSize: 26, color: "#a9b1c3" }, card);
      const badge = stage.node({ name: "rating", x: CARD_W - 104, y: 16, w: 88, h: 48, radius: 24, color: "#000000b0", layout: "row", justify: "center", align: "center" }, card);
      stage.node({ text: `★ ${item.rating.toFixed(1)}`, fontSize: 26, fontWeight: 700, color: "#ffd166" }, badge);
      return { card, poster, glow, x: ROW_X + i * (CARD_W + GAP) };
    });
    const black = stage.cover("#000000");

    return (frame) => {
      heading.alpha = interpolate(frame, [0, 15], [0, 1]);
      cards.forEach((c, i) => {
        // Cards slide up one after another; then each is lit for its share of the video.
        const s = spring({ frame, fps: FPS, delay: 8 + i * 6, config: { damping: 15 } });
        c.card.y = interpolate(s, [0, 1], [ROW_Y + 160, ROW_Y]);
        c.card.alpha = interpolate(s, [0, 0.4], [0, 1]);
        const start = INTRO + i * PER_ITEM;
        const lit = interpolate(frame, [start, start + 10, start + PER_ITEM - 10, start + PER_ITEM], [0, 1, 1, 0]);
        c.glow.alpha = lit;
        c.card.scale = 1 + 0.05 * Easing.inOut(Easing.quad)(lit);
      });
      black.alpha = interpolate(frame, [LENGTH - 15, LENGTH - 1], [0, 1]);
    };
  },
});
