// Slow motion for the subpixel test: a text, a square box, a square image and a rounded box, each
// in its own band, moving right by 0.3 px a frame. Below them, the same text twice at rest: once
// between pixels (x = 40.4) and once on a whole pixel (x = 340), which must draw the same pixels.
import { defineComposition } from "@js-stack/reel";

export const BANDS = 4;
export const BAND = 64;
export const SPEED = 0.3;

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 60,
  background: "#000000",
  setup(stage) {
    const white = "#ffffff";
    const moving = [
      stage.node({ name: "text", y: 8, text: "Reel", fontSize: 40, color: white }),
      stage.node({ name: "box", y: BAND + 8, w: 48, h: 48, color: white }),
      stage.node({ name: "image", y: 2 * BAND + 8, w: 48, h: 48, src: "/square.png" }),
      stage.node({ name: "rounded", y: 3 * BAND + 8, w: 48, h: 48, radius: 12, color: white }),
    ];
    stage.node({ name: "rest between pixels", x: 40.4, y: 4 * BAND + 12, text: "Rest", fontSize: 40, color: white });
    stage.node({ name: "rest on a pixel", x: 340, y: 4 * BAND + 12, text: "Rest", fontSize: 40, color: white });
    return (frame) => {
      for (const n of moving) n.x = 40.13 + SPEED * frame;
    };
  },
});
