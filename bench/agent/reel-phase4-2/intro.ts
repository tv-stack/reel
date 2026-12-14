import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300;

const TITLE = "THE LAST LIGHTHOUSE";
const TAGLINE = "Some lights are kept for those who never come home.";
const META = "2026  ·  Drama  ·  2h 14m";
const SCORE = "8.7";

const ACCENT = "#f5c518";

export default defineComposition({
  width: W, height: H, fps: FPS, durationInFrames: LENGTH, background: "#05070a",
  async setup(stage) {
    // A blurred, darkened copy of the poster fills the background.
    const blurred = await stage.blur("/poster.jpg", 40);
    const bg = stage.node({ name: "backdrop", x: 0, y: 0, w: W, h: H, src: blurred, fit: "cover" });
    stage.node({ name: "shade", x: 0, y: 0, w: W, h: H, color: "#05070acc" });
    stage.node({ name: "shade-left", x: 0, y: 0, w: W, h: H, color: "#05070a00", colorEnd: "#05070aee", gradient: "horizontal" });

    // The poster, on the left.
    const posterX = 240;
    const posterY = 240;
    const poster = stage.node({
      name: "poster", x: posterX, y: posterY, w: 400, h: 600, radius: 12, src: "/poster.jpg", fit: "cover",
      shadow: { color: "#000000cc", blur: 60, spread: 0, x: 0, y: 24 },
    });

    // The text column, right of the poster.
    const colX = 740;
    const colW = 1824 - 96 - colX; // stays inside the title-safe box

    const titleY = 370; // centres the text block on the poster
    const title = stage.node({
      name: "title", x: colX, y: titleY, w: colW, text: TITLE, fontSize: 120, fontWeight: 800, color: "#ffffff",
    });
    while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;
    const titleH = stage.fit(title).height;

    const rule = stage.node({ name: "rule", x: colX, y: titleY + titleH + 24, w: 0, h: 6, radius: 3, color: ACCENT });

    const taglineY = titleY + titleH + 60;
    const tagline = stage.node({
      name: "tagline", x: colX, y: taglineY, w: colW, text: TAGLINE, fontSize: 40, color: "#d8dde6",
      wrap: true, maxLines: 2, lineHeight: 52,
    });
    const taglineH = stage.fit(tagline).height;

    // Rating row: a score badge, the score out of ten and a certificate.
    const rowY = taglineY + taglineH + 48;
    const badge = stage.node({ name: "score-badge", x: colX, y: rowY, w: 150, h: 72, radius: 10, color: ACCENT });
    const score = stage.node({
      name: "score", x: colX, y: rowY + 7, w: 150, text: SCORE, fontSize: 48, fontWeight: 800, color: "#111111", textAlign: "center",
    });
    const outOf = stage.node({ name: "out-of", x: colX + 172, y: rowY + 18, w: 120, text: "/ 10", fontSize: 36, color: "#ffffff" });
    const cert = stage.node({
      name: "certificate", x: colX + 300, y: rowY + 8, w: 120, h: 56, radius: 8,
      border: { width: 3, color: "#ffffff" },
    });
    const certText = stage.node({
      name: "certificate-text", x: colX + 300, y: rowY + 17, w: 120, text: "PG-13", fontSize: 32, fontWeight: 700, color: "#ffffff", textAlign: "center",
      allowOverlap: true,
    });
    const meta = stage.node({ name: "meta", x: colX + 450, y: rowY + 20, w: colW - 450, text: META, fontSize: 32, color: "#aab2bf" });

    const black = stage.cover("#000000");

    return (frame) => {
      // Background drifts in slowly for the whole video.
      bg.scale = interpolate(frame, [0, LENGTH - 1], [1.15, 1.05]);
      bg.alpha = interpolate(frame, [0, 30], [0, 1]);

      // Poster rises in with a spring.
      const p = spring({ frame, fps: FPS, delay: 6, config: { damping: 16 } });
      poster.y = interpolate(p, [0, 1], [posterY + 120, posterY]);
      poster.alpha = interpolate(frame, [6, 24], [0, 1]);
      poster.scale = interpolate(frame, [30, LENGTH - 1], [1, 1.04]);

      // Title slides in from the right.
      const t = spring({ frame, fps: FPS, delay: 24, config: { damping: 18 } });
      title.x = interpolate(t, [0, 1], [colX + 80, colX]);
      title.alpha = interpolate(frame, [24, 42], [0, 1]);

      rule.w = interpolate(frame, [40, 70], [0, 240], { easing: Easing.out(Easing.cubic) });

      tagline.alpha = interpolate(frame, [55, 75], [0, 1]);
      tagline.y = interpolate(frame, [55, 75], [taglineY + 20, taglineY], { easing: Easing.out(Easing.quad) });

      // Rating row pops in, element by element.
      const r = spring({ frame, fps: FPS, delay: 80, config: { damping: 12 } });
      badge.scale = interpolate(r, [0, 1], [0.6, 1]);
      badge.alpha = interpolate(frame, [80, 88], [0, 1]);
      // The score leaves before the fade to black: dark text on a darkening badge reads badly.
      score.alpha = interpolate(frame, [84, 94, LENGTH - 30, LENGTH - 15], [0, 1, 1, 0]);
      outOf.alpha = interpolate(frame, [90, 100], [0, 1]);
      cert.alpha = interpolate(frame, [96, 106], [0, 1]);
      certText.alpha = cert.alpha;
      meta.alpha = interpolate(frame, [102, 114], [0, 1]);

      // Fade to black over the last second.
      black.alpha = interpolate(frame, [LENGTH - 30, LENGTH - 1], [0, 1], { easing: Easing.in(Easing.quad) });
    };
  },
});
