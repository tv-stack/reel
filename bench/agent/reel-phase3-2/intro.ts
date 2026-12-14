import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

// The film (invented).
const TITLE = "The Last Lighthouse";
const TAGLINE = "When the light goes out, the sea remembers.";
const RATING = "PG-13";
const RATING_NOTE = "Some peril and intense sequences";
const SCORE = "8.4 / 10";

const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300; // 10 s

// Layout: poster on the left, text column on the right, all inside the title-safe box.
const POSTER = { x: 240, y: 180, w: 480, h: 720 };
const COL_X = 840;
const COL_W = 900; // ends at 1740, inside 1824

export default defineComposition({
  width: W,
  height: H,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#05070c",
  async setup(stage) {
    // A blurred, dimmed copy of the poster fills the background.
    const blurred = await stage.blur("/poster.jpg", 40);
    const bg = stage.node({ name: "bg", x: 0, y: 0, w: W, h: H, src: blurred, fit: "cover" });
    stage.node({ name: "bg-shade", x: 0, y: 0, w: W, h: H, color: "#05070cc8" });
    // A darker band behind the text column, for contrast.
    stage.node({ name: "col-shade", x: 0, y: 0, w: W, h: H, color: "#05070c00", colorEnd: "#05070cee", gradient: "horizontal" });

    const poster = stage.node({
      name: "poster", ...POSTER, src: "/poster.jpg", fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 60, spread: 0, x: 0, y: 24 },
    });

    const title = stage.node({
      name: "title", x: COL_X, y: 300, w: COL_W, text: TITLE,
      fontSize: 120, fontWeight: 800, color: "#ffffff",
    });
    while (!stage.fit(title).fits && title.fontSize > 64) title.fontSize -= 4;
    const titleY = 300;
    const ruleY = titleY + stage.fit(title).height + 28;

    const rule = stage.node({ name: "rule", x: COL_X, y: ruleY, w: 160, h: 6, radius: 3, color: "#f2b84b" });

    const tagline = stage.node({
      name: "tagline", x: COL_X, y: ruleY + 40, w: COL_W, text: TAGLINE, wrap: true, maxLines: 2,
      fontSize: 44, fontWeight: 400, color: "#e6e9f0",
    });
    const ratingY = ruleY + 40 + stage.fit(tagline).height + 56;

    // The rating: a bordered badge, its note, and a score.
    const badge = stage.node({
      name: "rating-badge", x: COL_X, y: ratingY, w: 170, h: 72, radius: 8,
      border: { width: 3, color: "#ffffff" }, color: "#00000000",
    });
    const badgeText = stage.node({
      name: "rating", x: COL_X, y: ratingY + 12, w: 170, text: RATING, textAlign: "center",
      fontSize: 40, fontWeight: 800, color: "#ffffff",
    });
    const note = stage.node({
      name: "rating-note", x: COL_X + 200, y: ratingY + 18, w: COL_W - 200, text: RATING_NOTE,
      fontSize: 32, color: "#c9ced8",
    });
    const score = stage.node({
      name: "score", x: COL_X, y: ratingY + 110, w: COL_W, text: `Critics' score  ${SCORE}`,
      fontSize: 36, fontWeight: 700, color: "#f2b84b",
    });

    // FIX: center the text block on the poster's middle (it sat 20 px high).
    const blockBottom = ratingY + 110 + stage.fit(score).height;
    const shift = Math.round(POSTER.y + POSTER.h / 2 - (titleY + blockBottom) / 2);
    for (const n of [title, rule, tagline, badge, badgeText, note, score]) n.y += shift;
    const taglineY = tagline.y;

    const black = stage.cover("#000000");

    return (frame) => {
      // Background: fades in and drifts slowly.
      bg.alpha = interpolate(frame, [0, 30], [0, 1]);
      bg.scale = interpolate(frame, [0, LENGTH - 1], [1.08, 1.0]);

      // Poster: springs up from below, then a slow push.
      const p = spring({ frame, fps: FPS, delay: 10, config: { damping: 16 } });
      poster.y = interpolate(p, [0, 1], [POSTER.y + 120, POSTER.y]);
      poster.alpha = interpolate(frame, [10, 30], [0, 1]);
      poster.scale = interpolate(frame, [40, LENGTH - 1], [1, 1.04]);

      // Title: slides in from the right.
      const t = spring({ frame, fps: FPS, delay: 40, config: { damping: 18 } });
      title.x = interpolate(t, [0, 1], [COL_X + 200, COL_X]);
      title.alpha = interpolate(frame, [40, 60], [0, 1]);

      rule.w = interpolate(frame, [65, 90], [0, 160], { easing: Easing.out(Easing.cubic) });
      rule.alpha = frame < 65 ? 0 : 1;

      tagline.alpha = interpolate(frame, [85, 110], [0, 1]);
      tagline.y = interpolate(frame, [85, 110], [taglineY + 20, taglineY], { easing: Easing.out(Easing.quad) });

      const r = interpolate(frame, [125, 145], [0, 1]);
      badge.alpha = r;
      badgeText.alpha = r;
      note.alpha = interpolate(frame, [135, 155], [0, 1]);
      score.alpha = interpolate(frame, [150, 170], [0, 1]);

      // Fade to black over the last second.
      black.alpha = interpolate(frame, [LENGTH - 30, LENGTH - 1], [0, 1], { easing: Easing.inOut(Easing.quad) });
    };
  },
});
