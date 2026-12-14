// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A film intro: the poster over a blurred copy of itself, a text block centered on the poster
// (kicker, title, meta, a rating badge), each part rising in, then a fade to black. Edit FILM,
// POSTER and COLORS, then `reel check intro.ts --sheet` (problems and the timeline in one call).
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import { centerIn, row, stack } from "@js-stack/reel/layout";

const FILM = {
  kicker: "A FILM BY NAOMI ARVELO",
  title: "Where the Sky Bends",
  meta: "2026  ·  Sci-Fi / Drama  ·  1 h 58 min",
  score: "8.4",
  outOf: "/ 10",
  certificate: "PG-13",
};
// A file in public/ (400x600 or any 2:3 picture). `reel init` adds a placeholder if there is none.
const POSTER = "/poster.jpg";
const COLORS = { background: "#07090d", accent: "#f0a35e", text: "#ffffff", soft: "#c9ced8", dark: "#07090d" };
const FPS = 30;
const LENGTH = seconds(10, FPS);
const W = 1920;
const H = 1080;
// The title-safe area: 5% in from each edge; the templates keep 192 px from the sides.
const SAFE_X = 192;
// The poster, 2:3, in the middle of the height; the text column starts 96 px right of it.
const POSTER_BOX = { x: SAFE_X, y: 180, w: 480, h: 720 };
const TEXT_X = POSTER_BOX.x + POSTER_BOX.w + 96;
const TEXT_W = W - SAFE_X - TEXT_X;

export default defineComposition({
  width: W,
  height: H,
  fps: FPS,
  durationInFrames: LENGTH,
  background: COLORS.background,
  async setup(stage) {
    // A blurred copy of the poster fills the picture, under a shade that keeps the text readable.
    const blurred = await stage.blur(POSTER, 40);
    const backdrop = stage.node({ name: "backdrop", w: W, h: H, src: blurred, fit: "cover" });
    stage.node({ name: "shade", w: W, h: H, color: "#07090df2", colorEnd: "#07090d99", gradient: "horizontal" });
    const poster = stage.node({
      name: "poster", ...POSTER_BOX, src: POSTER, fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 48, y: 20 },
    });

    const kicker = stage.node({ name: "kicker", text: FILM.kicker, fontSize: 32, fontWeight: 600, color: COLORS.accent });
    // One line as wide as the column: the font shrinks until the title fits.
    const title = stage.node({ name: "title", w: TEXT_W, text: FILM.title, fontSize: 120, fontWeight: 800, color: COLORS.text });
    while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;
    const meta = stage.node({ name: "meta", w: TEXT_W, text: FILM.meta, fontSize: 40, color: COLORS.soft });

    // The rating row: a gold badge with the score centered in it, "/ 10", and a framed certificate.
    const rating = stage.node({ name: "rating" });
    const badge = stage.node({ name: "badge", w: 132, h: 76, radius: 12, color: COLORS.accent }, rating);
    const score = stage.node({ name: "score", text: FILM.score, fontSize: 52, fontWeight: 800, color: COLORS.dark }, rating);
    const outOf = stage.node({ name: "out of", text: FILM.outOf, fontSize: 40, color: COLORS.text }, rating);
    const frame = stage.node({ name: "certificate box", w: 130, h: 56, radius: 8, border: { width: 3, color: COLORS.soft } }, rating);
    const certificate = stage.node({ name: "certificate", text: FILM.certificate, fontSize: 30, fontWeight: 700, color: COLORS.soft }, rating);
    row(stage, [badge, outOf, frame], { gap: 24 });
    centerIn(stage, score, badge);
    centerIn(stage, certificate, frame);

    // The block, centered on the poster's height: no placing by eye.
    const parts = [kicker, title, meta, rating];
    stack(stage, parts, { x: TEXT_X, gap: [16, 20, 44], centerOn: poster });
    const homes = parts.map((n) => n.y);

    // Fading to black is a cover on top: a parent's alpha would fade each child on its own.
    const black = stage.cover("#000000");
    const ease = { easing: Easing.out(Easing.cubic) };

    return (f) => {
      backdrop.alpha = interpolate(f, [0, 30], [0, 1]);
      backdrop.scale = interpolate(f, [0, LENGTH - 1], [1.1, 1.2]);
      const p = spring({ frame: f, fps: FPS, delay: 6, config: { damping: 16 } });
      poster.alpha = interpolate(f, [6, 20], [0, 1]);
      poster.y = POSTER_BOX.y + interpolate(p, [0, 1], [60, 0]);
      // Each part rises in after the one before it.
      parts.forEach((n, i) => {
        const start = 30 + i * 18;
        n.alpha = interpolate(f, [start, start + 16], [0, 1]);
        n.y = homes[i]! + interpolate(f, [start, start + 20], [30, 0], ease);
      });
      black.alpha = interpolate(f, [LENGTH - 30, LENGTH - 1], [0, 1]);
    };
  },
});
