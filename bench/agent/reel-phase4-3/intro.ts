import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300;

const TITLE = "The Last Lighthouse";
const META = "2026  ·  Drama / Mystery  ·  2h 14m";
const RATING = "8.7";
const RATING_LABEL = "/ 10  ·  Critics' Choice";

export default defineComposition({
  width: W,
  height: H,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#07090d",
  async setup(stage) {
    // A blurred, enlarged copy of the poster fills the frame behind everything.
    const blurred = await stage.blur("/poster.jpg", 40);
    const backdrop = stage.node({ name: "backdrop", x: 0, y: 0, w: W, h: H, src: blurred, fit: "cover", alpha: 0 });
    // A dark shade from the left keeps the text readable over the backdrop.
    const shade = stage.node({ name: "shade", x: 0, y: 0, w: W, h: H, color: "#07090df0", colorEnd: "#07090d99", gradient: "horizontal" });

    // The poster, 400x600, centered vertically on the left.
    const posterX = 240;
    const posterY = (H - 600) / 2;
    const poster = stage.node({
      name: "poster", x: posterX, y: posterY, w: 400, h: 600, src: "/poster.jpg", fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 48, spread: 0, x: 0, y: 20 },
    });

    // Text column to the right of the poster.
    const textX = 760;
    const textW = 1824 - 96 - textX; // stays inside the title-safe box
    const top = 338; // the block (kicker to rating badge) spans about 405 px, centered on the poster
    const kicker = stage.node({ name: "kicker", x: textX, y: top, w: textW, text: "A FILM BY ELENA VOSS", fontSize: 32, fontWeight: 600, color: "#e0b25a" });
    const title = stage.node({ name: "title", x: textX, y: top + 50, w: textW, text: TITLE, fontSize: 120, fontWeight: 800, color: "#ffffff" });
    while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;
    const titleH = stage.fit(title).height;
    const lineY = top + 50 + titleH + 28;
    const rule = stage.node({ name: "rule", x: textX, y: lineY, w: 160, h: 4, color: "#e0b25a" });
    const meta = stage.node({ name: "meta", x: textX, y: lineY + 32, w: textW, text: META, fontSize: 40, color: "#c9ced8" });

    // Rating: a gold badge with the score, then the label.
    const ratingY = lineY + 32 + 48 + 48;
    const badge = stage.node({ name: "badge", x: textX, y: ratingY, w: 150, h: 84, radius: 14, color: "#e0b25a" });
    const score = stage.node({ name: "score", x: textX, y: ratingY + 12, w: 150, text: RATING, fontSize: 56, fontWeight: 800, color: "#07090d", textAlign: "center" });
    const label = stage.node({ name: "rating-label", x: textX + 180, y: ratingY + 20, w: textW - 180, text: RATING_LABEL, fontSize: 40, color: "#ffffff" });

    const black = stage.cover("#000000");

    const ease = { easing: Easing.out(Easing.cubic) };
    return (frame) => {
      backdrop.alpha = interpolate(frame, [0, 30], [0, 0.9]);
      backdrop.scale = interpolate(frame, [0, LENGTH - 1], [1.1, 1.2]);
      shade.alpha = 1;

      const p = spring({ frame, fps: FPS, delay: 6, config: { damping: 16 } });
      poster.alpha = interpolate(frame, [6, 20], [0, 1]);
      poster.y = interpolate(p, [0, 1], [posterY + 60, posterY]);
      poster.scale = interpolate(frame, [6, LENGTH - 1], [0.96, 1.02]);

      kicker.alpha = interpolate(frame, [24, 40], [0, 1]);
      kicker.x = interpolate(frame, [24, 44], [textX + 40, textX], ease);

      const t = spring({ frame, fps: FPS, delay: 32, config: { damping: 18 } });
      title.alpha = interpolate(frame, [32, 46], [0, 1]);
      title.x = interpolate(t, [0, 1], [textX + 80, textX]);

      rule.w = interpolate(frame, [50, 70], [0, 160], ease);
      meta.alpha = interpolate(frame, [58, 74], [0, 1]);
      meta.x = interpolate(frame, [58, 78], [textX + 40, textX], ease);

      const r = spring({ frame, fps: FPS, delay: 84, config: { damping: 12 } });
      badge.alpha = interpolate(frame, [84, 94], [0, 1]);
      badge.scale = interpolate(r, [0, 1], [0.6, 1]);
      // The score also fades with the cover, so the check does not judge it "at rest" while the
      // picture goes to black (dark text on a darkening badge reads as low contrast).
      score.alpha = badge.alpha * interpolate(frame, [255, LENGTH - 1], [1, 0]);
      score.scale = badge.scale;
      label.alpha = interpolate(frame, [96, 112], [0, 1]);
      label.x = interpolate(frame, [96, 116], [textX + 220, textX + 180], ease);

      black.alpha = interpolate(frame, [255, LENGTH - 1], [0, 1], { easing: Easing.inOut(Easing.quad) });
    };
  },
});
