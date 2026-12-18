// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A 6-second title intro on the stage API: a kicker, a title that springs in, an accent line
// that draws itself, a subtitle, and a fade to black. The words and the accent are input props:
// edit them in `props` (or in Reel Studio's Inputs panel), the rest in COLORS.
//   reel still scene.ts --frame 60 · reel sheet scene.ts · reel check scene.ts · reel render scene.ts
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import { color, text } from "@js-stack/reel/schema";

const COLORS = { top: "#0d1321", bottom: "#1d2d44", text: "#ffffff", soft: "#c5cedd" };
const FPS = 30;
const LENGTH = seconds(6, FPS);
// The title-safe area: text stays 192 px in from the sides at 1920x1080.
const SAFE_X = 192;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: COLORS.top,
  props: {
    kicker: "EPISODE 1",
    title: "Video as code",
    subtitle: "Every frame is a function of its number",
    accent: "#f4a261",
  },
  schema: { kicker: text({ label: "Kicker" }), title: text({ label: "Title" }), subtitle: text({ label: "Subtitle" }), accent: color({ label: "Accent" }) },
  setup(stage, props) {
    stage.node({ name: "background", w: 1920, h: 1080, color: COLORS.top, colorEnd: COLORS.bottom });
    const kicker = stage.node({ name: "kicker", x: SAFE_X, y: 380, text: props.kicker, fontSize: 36, fontWeight: 700, color: props.accent });
    const title = stage.node({
      name: "title",
      x: SAFE_X,
      y: 430,
      w: 1920 - 2 * SAFE_X,
      text: props.title,
      fontSize: 160,
      fontWeight: 800,
      color: COLORS.text,
    });
    // One line: the font shrinks until the title fits its box.
    while (!stage.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
    const bottom = 430 + stage.fit(title).height;
    const line = stage.node({ name: "line", x: SAFE_X, y: bottom + 24, w: 0, h: 8, radius: 4, color: props.accent });
    const subtitle = stage.node({ name: "subtitle", x: SAFE_X, y: bottom + 64, text: props.subtitle, fontSize: 48, color: COLORS.soft });
    const black = stage.cover("#000000");

    return (frame) => {
      kicker.alpha = interpolate(frame, [0, 15], [0, 1]);
      const enter = spring({ frame, fps: FPS, delay: 8, config: { damping: 14 } });
      title.x = interpolate(enter, [0, 1], [SAFE_X - 160, SAFE_X]);
      title.alpha = interpolate(frame, [8, 22], [0, 1]);
      line.w = interpolate(frame, [20, 55], [0, 480], { easing: Easing.out(Easing.cubic) });
      subtitle.alpha = interpolate(frame, [40, 60], [0, 1]);
      subtitle.y = bottom + 64 + interpolate(frame, [40, 60], [20, 0], { easing: Easing.out(Easing.quad) });
      black.alpha = interpolate(frame, [LENGTH - 20, LENGTH - 1], [0, 1]);
    };
  },
});
