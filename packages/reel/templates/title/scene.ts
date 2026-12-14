// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A title card: the text is at the top, the timing in seconds. Edit TEXT and COLORS, then
// `reel still scene.ts --frame 60`, `reel sheet scene.ts` and `reel check scene.ts`.
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";

const TEXT = {
  kicker: "A JS-STACK PRODUCTION",
  title: "The Last Lighthouse",
  subtitle: "A film about the sea, the dark and the people who keep watch",
};
const COLORS = { top: "#0f1b2d", bottom: "#2b1236", accent: "#ffb347", text: "#ffffff", soft: "#c9cfdd" };
const FPS = 30;
const LENGTH = seconds(5, FPS);
// The title-safe area: 5% in from each edge (192 px and 108 px at 1920x1080).
const SAFE_X = 192;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: COLORS.top,
  setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: COLORS.top, colorEnd: COLORS.bottom });
    const kicker = stage.node({
      name: "kicker",
      x: SAFE_X,
      y: 360,
      text: TEXT.kicker,
      fontSize: 32,
      fontWeight: 600,
      color: COLORS.accent,
    });
    // One line, as wide as the safe area: the font shrinks until the title fits.
    const title = stage.node({
      name: "title",
      x: SAFE_X,
      y: 410,
      w: 1920 - 2 * SAFE_X,
      text: TEXT.title,
      fontSize: 150,
      fontWeight: 800,
      color: COLORS.text,
    });
    while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
    const titleBottom = 410 + stage.fit(title).height;
    const line = stage.node({ name: "line", x: SAFE_X, y: titleBottom + 24, w: 0, h: 8, radius: 4, color: COLORS.accent });
    const subtitle = stage.node({
      name: "subtitle",
      x: SAFE_X,
      y: titleBottom + 64,
      w: 1920 - 2 * SAFE_X,
      wrap: true,
      maxLines: 2,
      text: TEXT.subtitle,
      fontSize: 44,
      color: COLORS.soft,
    });
    // Fading to black is a cover on top: a parent's alpha would fade each child on its own.
    const black = stage.cover("#000000");

    return (frame) => {
      kicker.alpha = interpolate(frame, [5, 20], [0, 1]);
      const s = spring({ frame, fps: FPS, delay: 10, config: { damping: 14 } });
      title.x = interpolate(s, [0, 1], [SAFE_X - 120, SAFE_X]);
      title.alpha = interpolate(frame, [10, 25], [0, 1]);
      line.w = interpolate(frame, [25, 55], [0, 360], { easing: Easing.out(Easing.cubic) });
      subtitle.alpha = interpolate(frame, [45, 65], [0, 1]);
      subtitle.y = titleBottom + 64 + interpolate(frame, [45, 65], [20, 0], { easing: Easing.out(Easing.quad) });
      black.alpha = interpolate(frame, [LENGTH - 20, LENGTH - 1], [0, 1]);
    };
  },
});
