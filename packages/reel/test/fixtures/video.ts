// A clip inside the video: placed at frame 10, trimmed, at its own size and scaled up, and in a
// sequence. The tests compare frames reached in different ways (see browser.test.ts).
import { defineComposition } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

const params = new URLSearchParams(globalThis.location?.search ?? "");

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  background: "#000000",
  async setup(stage) {
    const v = await video(stage, "/clip.mp4", { from: 10, x: 0, y: 0, w: 160, h: 90, name: "clip" });
    await video(stage, "/clip.mp4", { trimStart: 1, playbackRate: 2, loop: true, x: 160, y: 0, w: 160, h: 90, muted: true });
    stage.sequence({ from: 30, durationInFrames: 30 }, async (s) => {
      await video(s, "/clip.mp4", { x: 80, y: 90, w: 160, h: 90, fit: "cover", radius: 12, volume: 0.5 });
    });
    void v;
    void params;
  },
});
