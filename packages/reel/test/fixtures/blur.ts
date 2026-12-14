// An image whose blur radius changes from frame to frame (stage.variableBlur).
import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  async setup(stage) {
    const photo = await stage.variableBlur("/photo.jpg", 24, { name: "photo", w: 320, h: 180, fit: "cover" });
    return (frame) => {
      photo.radius = interpolate(frame, [0, 59], [0, 24]);
    };
  },
});
