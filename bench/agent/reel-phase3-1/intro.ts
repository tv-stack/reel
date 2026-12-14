import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const FILM = {
  title: "THE LAST LIGHTHOUSE",
  tagline: "When the light goes out, the sea remembers.",
  rating: 4.5,
  score: "4.5 / 5",
  certificate: "PG-13",
  meta: "2026  ·  Drama / Mystery  ·  1h 58m",
};

const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300;

export default defineComposition({
  width: W, height: H, fps: FPS, durationInFrames: LENGTH, background: "#05070c",
  async setup(stage) {
    // Background: the poster blurred and scaled to cover, with a dark shade over it.
    const bg = await stage.variableBlur("/poster.jpg", 32, { name: "bg", w: W, h: H, fit: "cover" });
    const shade = stage.node({ name: "shade", w: W, h: H, color: "#05070caa", colorEnd: "#05070cee", gradient: "horizontal" });

    // The poster on the left.
    const PX = 192, PY = 120, PW = 560, PH = 840;
    const poster = stage.node({
      name: "poster", x: PX, y: PY, w: PW, h: PH, radius: 16, src: "/poster.jpg", fit: "cover",
      shadow: { color: "#000000cc", blur: 48, spread: 0, x: 0, y: 16 },
    });

    // The text column on the right.
    const TX = 880, TW = W - 192 - TX;
    const meta = stage.node({ name: "meta", x: TX, y: 250, w: TW, text: FILM.meta, fontSize: 32, color: "#9fb3c8" });
    const title = stage.node({
      name: "title", x: TX, y: 310, w: TW, text: FILM.title, wrap: true, maxLines: 2,
      fontSize: 128, fontWeight: 800, color: "#ffffff",
    });
    // lineHeight is in pixels: keep it tight (1.05 x fontSize) while shrinking to fit.
    title.lineHeight = Math.round(title.fontSize * 1.05);
    while (!stage.fit(title).fits && title.fontSize > 64) {
      title.fontSize -= 4;
      title.lineHeight = Math.round(title.fontSize * 1.05);
    }
    const titleBottom = 310 + stage.fit(title).height;

    const taglineY = titleBottom + 36;
    const tagline = stage.node({
      name: "tagline", x: TX, y: taglineY, w: 600, text: FILM.tagline, wrap: true, maxLines: 2,
      fontSize: 44, color: "#e6d3a3",
    });
    const taglineBottom = taglineY + stage.fit(tagline).height;

    // Rating: five stars (bars filled by score), the score and a certificate badge.
    const ratingY = taglineBottom + 56;
    const stars: { back: any; fill: any }[] = [];
    const STAR = 44, STAR_GAP = 14;
    for (let i = 0; i < 5; i++) {
      const x = TX + i * (STAR + STAR_GAP);
      const back = stage.node({ name: `star${i}`, x, y: ratingY, w: STAR, h: STAR, radius: 10, color: "#ffffff22" });
      const fill = stage.node({ name: `star${i}-fill`, x, y: ratingY, w: 0, h: STAR, radius: 10, color: "#f5c518" });
      stars.push({ back, fill });
    }
    const scoreX = TX + 5 * (STAR + STAR_GAP) + 16;
    const score = stage.node({ name: "score", x: scoreX, y: ratingY - 2, w: 170, text: FILM.score, fontSize: 44, fontWeight: 700, color: "#ffffff" });
    const badge = stage.node({
      name: "badge", x: scoreX + 180, y: ratingY - 4, w: 150, h: 52, radius: 8,
      border: { width: 3, color: "#ffffff" }, color: "#00000000",
    });
    const cert = stage.node({ name: "cert", x: 0, y: 6, w: 150, text: FILM.certificate, fontSize: 34, fontWeight: 700, textAlign: "center", color: "#ffffff" }, badge);

    const black = stage.cover("#000000");

    return (frame) => {
      // Open from black, close to black.
      black.alpha = interpolate(frame, [0, 20, LENGTH - 40, LENGTH - 1], [1, 0, 0, 1]);
      bg.radius = interpolate(frame, [0, 90], [32, 16], { easing: Easing.out(Easing.cubic) });
      bg.node.scale = interpolate(frame, [0, LENGTH - 1], [1.08, 1.0]);
      shade.alpha = 1;

      // Poster slides up and settles, then pushes in slowly.
      const p = spring({ frame, fps: FPS, delay: 10, config: { damping: 16 } });
      poster.y = interpolate(p, [0, 1], [PY + 80, PY]);
      poster.alpha = interpolate(frame, [10, 30], [0, 1]);
      poster.scale = interpolate(frame, [40, LENGTH - 1], [1, 1.03]);

      // Text comes in from the right, one line after another.
      const ins = [meta, title, tagline];
      const delays = [35, 45, 75];
      ins.forEach((n, i) => {
        const s = spring({ frame, fps: FPS, delay: delays[i], config: { damping: 20 } });
        n.x = interpolate(s, [0, 1], [TX + 60, TX]);
        n.alpha = interpolate(frame, [delays[i], delays[i] + 15], [0, 1]);
      });

      // Rating: stars fill one after another, then the score and badge appear.
      const r0 = 105;
      stars.forEach(({ back, fill }, i) => {
        const a = interpolate(frame, [r0 + i * 5, r0 + i * 5 + 8], [0, 1]);
        back.alpha = a;
        const amount = Math.max(0, Math.min(1, FILM.rating - i));
        fill.w = STAR * amount * interpolate(frame, [r0 + 10 + i * 6, r0 + 22 + i * 6], [0, 1], { easing: Easing.out(Easing.quad) });
        fill.alpha = a;
      });
      const sa = interpolate(frame, [r0 + 40, r0 + 55], [0, 1]);
      score.alpha = sa;
      badge.alpha = interpolate(frame, [r0 + 50, r0 + 65], [0, 1]);
      cert.alpha = 1;
    };
  },
});
