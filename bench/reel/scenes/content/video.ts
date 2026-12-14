// Video in video, 10 s at 1080p30: the 6 s clip full size, looped, with its sound, and two
// smaller copies over it (one from 2 s in at twice the speed, one at half speed), each decoded
// frame by frame in software. A title over the top. For bench/content.mjs.
import { defineComposition, interpolate } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 300,
  background: "#000000",
  async setup(stage) {
    await video(stage, "/clip.mp4", { w: 1920, h: 1080, loop: true, volume: 0.8 });
    const fast = await video(stage, "/clip.mp4", { from: 30, trimStart: 2, playbackRate: 2, loop: true, muted: true, x: 1248, y: 96, w: 576, h: 324, radius: 16 });
    const slow = await video(stage, "/clip.mp4", { from: 60, playbackRate: 0.5, loop: true, muted: true, x: 1248, y: 468, w: 576, h: 324, radius: 16 });
    const title = stage.node({ x: 96, y: 880, w: 1100, text: "Three clips, one frame each", fontSize: 72, fontWeight: 800, color: "#ffffff", shadow: { blur: 12, color: "#000000aa" } });
    const fade = stage.cover("#000000");
    return (frame) => {
      fast.node.alpha = interpolate(frame, [30, 45], [0, 1]);
      slow.node.alpha = interpolate(frame, [60, 75], [0, 1]);
      title.alpha = interpolate(frame, [0, 20], [0, 1]);
      fade.alpha = interpolate(frame, [285, 299], [0, 1]);
    };
  },
});
