// Scene (c) at 60 s (1800 frames): 36 slides of 50 frames, the six photos in turn (each blurred
// once). For the parallel render measurements (bench/RESULTS.md, phase 3).
import { defineComposition, Easing, interpolate } from "@js-stack/reel";

const PHOTOS = 6;
const SLIDES = 36;
const EACH = 50;
const BLUR = 24;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: SLIDES * EACH,
  background: "#000000",
  async setup(stage) {
    const blurred = await Promise.all(Array.from({ length: PHOTOS }, (_, i) => stage.blur(`/photos/${i + 1}.jpg`, BLUR)));
    const slides = Array.from({ length: SLIDES }, (_, i) => {
      const group = stage.node({ w: 1920, h: 1080, hidden: true });
      const back = stage.node({ w: 1920, h: 1080, src: blurred[i % PHOTOS] }, group);
      const card = stage.node(
        { x: 320, y: 180, w: 1280, h: 720, radius: 16, src: `/photos/${(i % PHOTOS) + 1}.jpg`, shadow: { color: "#000000aa", blur: 40, y: 12 } },
        group,
      );
      return { group, back, card };
    });
    return (frame) => {
      slides.forEach(({ group, back, card }, i) => {
        const local = frame - i * EACH;
        const alpha =
          i === 0
            ? interpolate(local, [EACH, EACH + 10], [1, 0])
            : interpolate(local, [-10, 0, EACH, EACH + 10], [0, 1, 1, i === SLIDES - 1 ? 1 : 0]);
        group.alpha = alpha;
        group.hidden = alpha <= 0;
        back.scale = interpolate(local, [-10, EACH + 10], [1.0, 1.12]);
        card.y = interpolate(local, [-10, 15], [300, 180], { easing: Easing.out(Easing.cubic) });
      });
    };
  },
});
