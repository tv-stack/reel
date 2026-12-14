// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A clip inside the video (@js-stack/reel/video): it plays in a rounded frame next to a title,
// then a second copy plays at twice the speed from 2 s in, looped, in a corner. Each frame shows
// the clip's picture at the matching time; the clip's sound is mixed into the soundtrack.
import { defineComposition, Easing, interpolate } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 240,
  background: "#10141c",
  async setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: "#10141c", colorEnd: "#1c2433" });
    const title = stage.node({ name: "title", x: 192, y: 200, w: 470, text: "A clip inside a video", fontSize: 72, fontWeight: 800, color: "#ffffff", wrap: true, maxLines: 2, lineHeight: 86 });
    const note = stage.node({ name: "note", x: 192, y: 420, w: 620, text: "Every frame shows the clip at the same time, decoded in software: stills, parallel and deterministic renders all agree.", fontSize: 34, color: "#c8d0dc", wrap: true, maxLines: 4, lineHeight: 46 });
    // The main clip: from frame 15, at its own speed (6 s, to frame 194), its sound at 80 %.
    const main = await video(stage, "/clip.mp4", { from: 15, x: 880, y: 200, w: 848, h: 477, radius: 24, volume: 0.8, fadeOut: 0.5, name: "main clip" });
    // The same file from 2 s in, twice as fast, looped and silent.
    const corner = await video(stage, "/clip.mp4", { from: 120, trimStart: 2, playbackRate: 2, loop: true, muted: true, x: 1408, y: 740, w: 320, h: 180, radius: 16, name: "corner clip" });
    const fade = stage.cover("#000000");
    return (frame) => {
      const rise = interpolate(frame, [0, 20], [0, 1], { easing: Easing.out(Easing.cubic) });
      title.alpha = rise;
      title.y = 200 + (1 - rise) * 40;
      note.alpha = interpolate(frame, [10, 30], [0, 1]);
      main.node.alpha = interpolate(frame, [15, 30, 180, 194], [0, 1, 1, 0]);
      corner.node.alpha = interpolate(frame, [120, 135], [0, 1]);
      fade.alpha = interpolate(frame, [225, 239], [0, 1]);
    };
  },
});
