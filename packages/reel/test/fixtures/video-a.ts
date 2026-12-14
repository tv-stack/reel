// The test clip on the whole picture from frame 0, at its own speed (compare with video-b.ts).
import { defineComposition } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 160,
  height: 90,
  fps: 30,
  durationInFrames: 60,
  async setup(stage) {
    await video(stage, "/clip.mp4", { w: 160, h: 90, muted: true });
  },
});
