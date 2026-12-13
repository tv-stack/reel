// A 10 s film intro: the poster, the title, the rating, then everything fades to black.
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

const FADE_OUT = 30;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#000000",
  async setup(stage) {
    const { fps, durationInFrames } = stage.config;
    const blurred = await stage.blur("/poster.jpg", 30);

    const all = stage.node({ w: 1920, h: 1080 });
    const back = stage.node({ w: 1920, h: 1080, src: blurred, fit: "cover" }, all);
    const shade = stage.node({ w: 1920, h: 1080, color: "#000000cc", colorEnd: "#05060cf2", gradient: "horizontal" }, all);

    const poster = stage.node(
      { x: 220, y: 165, w: 500, h: 750, radius: 14, src: "/poster.jpg", fit: "cover", shadow: { color: "#000000cc", blur: 50, y: 18 } },
      all,
    );

    const kicker = stage.node({ x: 860, y: 255, text: "A FILM BY MARA VELLINI", fontSize: 30, fontWeight: "600", color: "#d9b26a" }, all);
    const title = stage.node({ x: 860, y: 300, w: 1000, text: "THE SALT ORCHARD", fontSize: 120, lineHeight: 128, fontWeight: "800", color: "#ffffff" }, all);
    const bar = stage.node({ x: 864, y: 575, w: 0, h: 6, radius: 3, color: "#d9b26a" }, all);
    const tagline = stage.node(
      { x: 860, y: 610, w: 1000, text: "Some harvests take a lifetime. Some take everything.", fontSize: 36, color: "#c9cdd8" },
      all,
    );

    // Rating: an age-rating badge and a critics' score.
    const rating = stage.node({ x: 860, y: 705 }, all);
    const badge = stage.node(
      { w: 150, h: 64, radius: 8, border: { width: 3, color: "#ffffff" }, color: "#00000000" },
      rating,
    );
    stage.node({ x: 0, y: 12, w: 150, text: "PG-13", fontSize: 34, fontWeight: "700", color: "#ffffff", textAlign: "center" }, badge);
    const score = stage.node({ x: 190, y: 6, text: "8.7 / 10", fontSize: 44, fontWeight: "700", color: "#d9b26a" }, rating);
    const scoreNote = stage.node({ x: 400, y: 18, text: "CRITICS' RATING", fontSize: 26, fontWeight: "600", color: "#9aa0b0" }, rating);
    const date = stage.node({ x: 860, y: 830, text: "IN CINEMAS MARCH 2027", fontSize: 32, fontWeight: "600", color: "#ffffff" }, all);

    // Fade out with a black layer on top: a group alpha would fade each layer on its own and
    // let the backdrop show through the shade.
    const black = stage.node({ w: 1920, h: 1080, color: "#000000", alpha: 0 });

    return (frame) => {
      black.alpha = interpolate(frame, [durationInFrames - FADE_OUT, durationInFrames - 1], [0, 1]);
      back.alpha = interpolate(frame, [0, 25], [0, 1]);
      back.scale = interpolate(frame, [0, durationInFrames], [1.05, 1.18]);
      shade.alpha = 1;

      // Poster rises in, then drifts slowly closer.
      const p = spring({ frame: frame - 5, fps, config: { damping: 16 } });
      poster.alpha = interpolate(frame, [5, 25], [0, 1]);
      poster.y = interpolate(p, [0, 1], [320, 165], { extrapolateRight: "extend" });
      poster.scale = interpolate(frame, [30, durationInFrames], [1, 1.04]);

      // Title block slides in from the right.
      const t = spring({ frame: frame - 35, fps, config: { damping: 18 } });
      kicker.alpha = interpolate(frame, [30, 50], [0, 1]);
      title.alpha = interpolate(frame, [35, 55], [0, 1]);
      title.x = interpolate(t, [0, 1], [960, 860], { extrapolateRight: "extend" });
      bar.w = interpolate(frame, [55, 85], [0, 360], { easing: Easing.out(Easing.cubic) });
      tagline.alpha = interpolate(frame, [70, 95], [0, 1]);
      tagline.y = interpolate(frame, [70, 95], [640, 610], { easing: Easing.out(Easing.quad) });

      // Rating pops in.
      const r = spring({ frame: frame - 110, fps, config: { damping: 12 } });
      rating.alpha = interpolate(frame, [110, 125], [0, 1]);
      badge.scale = interpolate(r, [0, 1], [0.6, 1], { extrapolateRight: "extend" });
      score.alpha = interpolate(frame, [120, 140], [0, 1]);
      scoreNote.alpha = interpolate(frame, [130, 150], [0, 1]);
      date.alpha = interpolate(frame, [160, 185], [0, 1]);
    };
  },
});
