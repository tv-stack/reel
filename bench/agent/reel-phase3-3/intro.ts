import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

// A 10 s film intro: blurred poster backdrop, the poster sliding in, title, tagline, rating, fade to black.
const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300;

const TITLE = "THE LAST LIGHTHOUSE";
const TAGLINE = "Every storm keeps a secret. This one kept\u00a0her\u00a0brother.";
const STARS = "★★★★";
const SCORE = "4.0 / 5";
const META = "PG-13  ·  2026  ·  Drama, Mystery  ·  1h 52m";

export default defineComposition({
  width: W, height: H, fps: FPS, durationInFrames: LENGTH, background: "#05070a",
  async setup(stage) {
    // Backdrop: the poster blurred, covering the frame, with a dark shade over it.
    const blurred = await stage.blur("/poster.jpg", 40);
    const backdrop = stage.node({ name: "backdrop", x: 0, y: 0, w: W, h: H, src: blurred, fit: "cover" });
    stage.node({ name: "shade", x: 0, y: 0, w: W, h: H, color: "#00000088", colorEnd: "#000000e6", gradient: "horizontal" });

    // The poster (400x600 source, shown at 2:3).
    const PX = 192, PY = 140, PW = 534, PH = 800;
    const poster = stage.node({
      name: "poster", x: PX, y: PY, w: PW, h: PH, src: "/poster.jpg", fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 60, spread: 0, x: 0, y: 24 },
    });

    // Text column to the right of the poster.
    const TX = PX + PW + 96;
    const TW = 1824 - TX;
    const title = stage.node({
      name: "title", x: TX, y: 300, w: TW, text: TITLE, fontSize: 120, fontWeight: 800, color: "#ffffff",
    });
    while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;
    const titleH = stage.fit(title).height;

    const rule = stage.node({ name: "rule", x: TX, y: 300 + titleH + 28, w: 0, h: 6, radius: 3, color: "#f2b134" });

    const tagY = 300 + titleH + 64;
    const tagline = stage.node({
      name: "tagline", x: TX, y: tagY, w: TW, text: TAGLINE, fontSize: 44, color: "#e6e9ee", wrap: true, maxLines: 2,
    });
    const tagH = stage.fit(tagline).height;

    const ratingY = tagY + tagH + 56;
    // Four gold stars, then one grey star right after them: four of five.
    const filledW = Math.ceil(stage.measure(STARS, { fontSize: 56 }).width);
    const stars = stage.node({ name: "stars", x: TX, y: ratingY, w: filledW, text: STARS, fontSize: 56, color: "#f2b134" });
    const empty = stage.node({ name: "star-empty", x: TX + filledW, y: ratingY, w: 64, text: "★", fontSize: 56, color: "#8a929e" });
    // Both scale around the middle of the five stars, so they pop in as one row.
    const rowMid = (filledW + 64) / 2;
    stars.pivotX = rowMid / filledW;
    empty.pivotX = (rowMid - filledW) / 64;
    const score = stage.node({ name: "score", x: TX + 340, y: ratingY + 4, w: 300, text: SCORE, fontSize: 52, fontWeight: 700, color: "#ffffff" });
    const meta = stage.node({ name: "meta", x: TX, y: ratingY + 100, w: TW, text: META, fontSize: 36, color: "#c3c9d2" });

    const black = stage.cover("#000000");

    return (frame) => {
      // Backdrop slowly pushes in.
      backdrop.scale = interpolate(frame, [0, LENGTH - 1], [1.05, 1.15]);

      // Poster: springs in from the left and fades in, then drifts slightly larger.
      const p = spring({ frame, fps: FPS, delay: 6, config: { damping: 16 } });
      poster.x = interpolate(p, [0, 1], [PX - 300, PX]);
      poster.alpha = interpolate(frame, [6, 24], [0, 1]);
      poster.scale = interpolate(frame, [30, LENGTH - 1], [1, 1.04]);

      // Title: rises and fades in.
      const t = spring({ frame, fps: FPS, delay: 30, config: { damping: 18 } });
      title.y = interpolate(t, [0, 1], [340, 300]);
      title.alpha = interpolate(frame, [30, 50], [0, 1]);

      rule.w = interpolate(frame, [50, 80], [0, 240], { easing: Easing.out(Easing.cubic) });

      tagline.alpha = interpolate(frame, [70, 95], [0, 1]);

      // Rating: stars then score, staggered.
      const r = spring({ frame, fps: FPS, delay: 110, config: { damping: 14 } });
      stars.alpha = interpolate(frame, [110, 125], [0, 1]);
      stars.scale = interpolate(r, [0, 1], [0.6, 1]);
      empty.alpha = stars.alpha;
      empty.scale = stars.scale;
      score.alpha = interpolate(frame, [125, 140], [0, 1]);
      meta.alpha = interpolate(frame, [145, 165], [0, 1]);

      // Fade the whole picture to black over the last second.
      black.alpha = interpolate(frame, [LENGTH - 30, LENGTH - 1], [0, 1], { easing: Easing.inOut(Easing.quad) });
    };
  },
});
