// The test clip from 0.5 s at twice its speed: its frame 15 shows the clip at 1.5 s, as frame 45
// of video-a.ts does.
import { defineComposition } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 160,
  height: 90,
  fps: 30,
  durationInFrames: 30,
  async setup(stage) {
    await video(stage, "/clip.mp4", { w: 160, h: 90, trimStart: 0.5, playbackRate: 2, muted: true });
  },
});
