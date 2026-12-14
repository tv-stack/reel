import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const FPS = 30;
const LENGTH = 300;
const TITLE = "THE LAST LIGHTHOUSE";
const TAGLINE = "Some lights are kept for the ones who never come home.";
const RATING = "PG-13";
const SCORE = "8.6 / 10";

export default defineComposition({
  width: 1920, height: 1080, fps: FPS, durationInFrames: LENGTH, background: "#05080c",
  async setup(stage) {
    // Background: the poster blurred and darkened, filling the frame.
    const bgSrc = await stage.blur("/poster.jpg", 40);
    const bg = stage.node({ name: "bg", x: 0, y: 0, w: 1920, h: 1080, src: bgSrc, fit: "cover" });
    stage.node({ name: "shade", x: 0, y: 0, w: 1920, h: 1080, color: "#05080cd0" });

    // The poster, centred vertically on the left.
    const poster = stage.node({
      name: "poster", x: 240, y: 240, w: 400, h: 600, src: "/poster.jpg", fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 40, spread: 0, x: 0, y: 16 },
    });

    // Text column to the right of the poster.
    const X = 760, W = 1000;
    const title = stage.node({
      name: "title", x: X, y: 360, w: W, text: TITLE, fontSize: 120, fontWeight: 800, color: "#ffffff",
    });
    while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
    const titleH = stage.fit(title).height;

    const line = stage.node({ name: "line", x: X, y: 360 + titleH + 24, w: 0, h: 4, color: "#f2b441" });

    const taglineY = 360 + titleH + 56;
    const tagline = stage.node({
      name: "tagline", x: X, y: taglineY, w: 760, text: TAGLINE, fontSize: 40, color: "#d8dee6", wrap: true, maxLines: 2,
    });
    const taglineH = stage.fit(tagline).height;

    const rowY = taglineY + taglineH + 48;
    const badge = stage.node({
      name: "badge", x: X, y: rowY, w: 150, h: 64, radius: 8, border: { width: 3, color: "#ffffff" },
    });
    const badgeText = stage.node({
      name: "rating", x: 0, y: 10, w: 150, text: RATING, fontSize: 38, fontWeight: 700, color: "#ffffff", textAlign: "center",
    }, badge);
    const score = stage.node({
      name: "score", x: X + 190, y: rowY + 8, w: 400, text: SCORE, fontSize: 40, fontWeight: 700, color: "#f2b441",
    });

    const black = stage.cover("#000000");

    return (frame) => {
      // Background slowly pushes in.
      bg.scale = interpolate(frame, [0, LENGTH - 1], [1.05, 1.15]);
      bg.alpha = interpolate(frame, [0, 30], [0, 1]);

      // Poster rises in with a spring.
      const p = spring({ frame, fps: FPS, delay: 6, config: { damping: 18 } });
      poster.y = interpolate(p, [0, 1], [320, 240]);
      poster.alpha = interpolate(frame, [6, 26], [0, 1]);
      poster.scale = interpolate(frame, [0, LENGTH - 1], [1, 1.04]);

      // Title slides in from the right.
      const t = spring({ frame, fps: FPS, delay: 30, config: { damping: 20 } });
      title.x = interpolate(t, [0, 1], [X + 120, X]);
      title.alpha = interpolate(frame, [30, 48], [0, 1]);

      // Accent line grows.
      line.w = interpolate(frame, [50, 80], [0, 240], { easing: Easing.out(Easing.cubic) });

      // Tagline fades in.
      tagline.alpha = interpolate(frame, [75, 100], [0, 1]);
      tagline.y = interpolate(frame, [75, 100], [taglineY + 20, taglineY], { easing: Easing.out(Easing.quad) });

      // Rating and score.
      const r = interpolate(frame, [120, 140], [0, 1]);
      badge.alpha = r;
      badgeText.alpha = r;
      score.alpha = interpolate(frame, [130, 150], [0, 1]);

      // Fade to black over the last second.
      black.alpha = interpolate(frame, [LENGTH - 30, LENGTH - 1], [0, 1]);
    };
  },
});
