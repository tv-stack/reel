import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const W = 1920;
const H = 1080;
const FPS = 30;
const LENGTH = 300;

const TITLE = "THE SALT ORCHARD";
const TAGLINE = "Some harvests take a lifetime.";
const META = "2026  ·  Drama  ·  2h 14m";
const RATING = "PG-13";
const SCORE = "8.7 / 10";

// Poster: 400x600 shown at 1.2x.
const PW = 480;
const PH = 720;
const PX = 192;
const PY = (H - PH) / 2;

// The text column, right of the poster.
const TX = PX + PW + 96;
const TW = W - 192 - TX;

export default defineComposition({
  width: W, height: H, fps: FPS, durationInFrames: LENGTH, background: "#0b0b10",
  async setup(stage) {
    // Backdrop: the poster blurred, filling the screen, under a dark shade.
    const blurred = await stage.blur("/poster.jpg", 40);
    const backdrop = stage.node({ name: "backdrop", x: 0, y: 0, w: W, h: H, src: blurred, fit: "cover", alpha: 0 });
    const shade = stage.node({ name: "shade", x: 0, y: 0, w: W, h: H, color: "#000000a0" });
    const vignette = stage.node({ name: "vignette", x: 0, y: H / 2, w: W, h: H / 2, color: "#00000000", colorEnd: "#000000cc", gradient: "vertical" });

    const poster = stage.node({
      name: "poster", x: PX, y: PY, w: PW, h: PH, src: "/poster.jpg", fit: "cover", radius: 12,
      shadow: { color: "#000000cc", blur: 48, spread: 0, x: 0, y: 24 },
    });

    // Title: shrink until it fits on one line in the column.
    const title = stage.node({
      name: "title", x: TX, y: 330, w: TW, text: TITLE, fontSize: 132, fontWeight: 800, color: "#ffffff",
    });
    while (!stage.fit(title).fits && title.fontSize > 64) title.fontSize -= 4;
    const titleH = stage.fit(title).height;

    const taglineY = 330 + titleH + 24;
    const tagline = stage.node({
      name: "tagline", x: TX, y: taglineY, w: TW, text: TAGLINE, fontSize: 48, color: "#e6e1d8",
    });

    const metaY = taglineY + stage.fit(tagline).height + 40;
    const meta = stage.node({
      name: "meta", x: TX, y: metaY, w: TW, text: META, fontSize: 36, color: "#b9b4ab",
    });

    // Rating row: an outlined certificate badge and the score.
    const rowY = metaY + stage.fit(meta).height + 48;
    const badge = stage.node({
      name: "rating-badge", x: TX, y: rowY, w: 180, h: 72, radius: 8, color: "#00000000",
      border: { width: 3, color: "#ffffff" },
    });
    const badgeText = stage.node({
      name: "rating", x: 0, y: 12, w: 180, text: RATING, fontSize: 40, fontWeight: 700, color: "#ffffff", textAlign: "center",
    }, badge);
    const score = stage.node({
      name: "score", x: TX + 180 + 40, y: rowY + 8, w: 400, text: SCORE, fontSize: 48, fontWeight: 700, color: "#f5c518",
    });

    const black = stage.cover("#000000");

    const ease = { easing: Easing.out(Easing.cubic) };
    return (frame) => {
      // Backdrop fades in and drifts slowly bigger.
      backdrop.alpha = interpolate(frame, [0, 30], [0, 1]);
      backdrop.scale = interpolate(frame, [0, LENGTH - 1], [1.05, 1.15]);
      shade.alpha = 1;
      vignette.alpha = 1;

      // Poster springs in from the left.
      const p = spring({ frame, fps: FPS, delay: 8, config: { damping: 16 } });
      poster.x = interpolate(p, [0, 1], [-PW - 100, PX]);
      poster.scale = interpolate(frame, [8, LENGTH - 1], [1, 1.03]);

      // Text lines rise and fade in one after another.
      const rise = (node: typeof title, y: number, start: number) => {
        node.alpha = interpolate(frame, [start, start + 18], [0, 1]);
        node.y = y + interpolate(frame, [start, start + 24], [40, 0], ease);
      };
      rise(title, 330, 30);
      rise(tagline, taglineY, 52);
      rise(meta, metaY, 70);
      rise(badge, rowY, 90);
      rise(score, rowY + 8, 98);
      badgeText.alpha = 1;

      // Fade to black over the last 30 frames.
      black.alpha = interpolate(frame, [LENGTH - 30, LENGTH - 1], [0, 1]);
    };
  },
});
