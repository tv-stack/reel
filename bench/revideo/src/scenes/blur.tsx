// Scene (c): images with blur, as bench/reel/scenes/blur.ts (canvas blur filter, 24 px).
import { Img, Node, blur, makeScene2D } from "@revideo/2d";
import { lerp, outCubic } from "../lerp";

const PHOTOS = 6;
const EACH = 50;

export default makeScene2D("blur", function* (view) {
  view.fill("#000000");
  const slides = Array.from({ length: PHOTOS }, (_, i) => {
    const src = `/photos/${i + 1}.jpg`;
    const group = new Node({});
    const back = new Img({ width: 1920, height: 1080, src, filters: [blur(24)] });
    const card = new Img({
      x: 0,
      width: 1280,
      height: 720,
      radius: 16,
      src,
      shadowColor: "#000000aa",
      shadowBlur: 40,
      shadowOffsetY: 12,
    });
    group.add([back, card]);
    view.add(group);
    return { group, back, card };
  });
  for (let f = 0; f < PHOTOS * EACH; f++) {
    slides.forEach(({ group, back, card }, i) => {
      const local = f - i * EACH;
      const alpha =
        i === 0
          ? lerp(local, [EACH, EACH + 10], [1, 0])
          : lerp(local, [-10, 0, EACH, EACH + 10], [0, 1, 1, i === PHOTOS - 1 ? 1 : 0]);
      group.opacity(alpha);
      group.zIndex(i);
      back.scale(lerp(local, [-10, EACH + 10], [1, 1.12]));
      // Top 180 px on a 1080 px screen is a centre offset of 0 for a 720 px card.
      card.y(lerp(local, [-10, 15], [300, 180], outCubic) - 180);
    });
    yield;
  }
});
