// Scene (c): images with blur. Six photos, 50 frames each: the photo blurred (24 px) fills the
// screen and zooms slowly; the sharp photo slides up on top of it; they cross-fade.
import { defineComposition, Easing, interpolate } from "@js-stack/reel";

const PHOTOS = 6;
const EACH = 50;
const BLUR = 24;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#000000",
  async setup(stage) {
    const slides = await Promise.all(
      Array.from({ length: PHOTOS }, async (_, i) => {
        const src = `/photos/${i + 1}.jpg`;
        const blurred = await stage.blur(src, BLUR);
        const group = stage.node({ w: 1920, h: 1080 });
        const back = stage.node({ w: 1920, h: 1080, src: blurred }, group);
        const card = stage.node(
          { x: 320, y: 180, w: 1280, h: 720, radius: 16, src, shadow: { color: "#000000aa", blur: 40, y: 12 } },
          group,
        );
        return { group, back, card };
      }),
    );
    return (frame) => {
      slides.forEach(({ group, back, card }, i) => {
        const start = i * EACH;
        const local = frame - start;
        const alpha =
          i === 0
            ? interpolate(local, [EACH, EACH + 10], [1, 0])
            : interpolate(local, [-10, 0, EACH, EACH + 10], [0, 1, 1, i === PHOTOS - 1 ? 1 : 0]);
        group.alpha = alpha;
        group.hidden = alpha <= 0;
        back.scale = interpolate(local, [-10, EACH + 10], [1.0, 1.12]);
        card.y = interpolate(local, [-10, 15], [300, 180], { easing: Easing.out(Easing.cubic) });
      });
    };
  },
});
