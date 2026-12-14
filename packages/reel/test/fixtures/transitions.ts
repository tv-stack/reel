// Four parts handing over with each transition: a fade through black, a crossfade, a slide that
// pushes, and a wipe. Each part is a full background and a title.
import { defineComposition } from "@js-stack/reel";
import { crossfade, fade, slide, transitionSeries, wipe } from "@js-stack/reel/transitions";

const part = (color: string, title: string) => (s: Parameters<Parameters<typeof transitionSeries>[1][number]["build"]>[0]) => {
  s.node({ w: 320, h: 180, color });
  s.node({ x: 40, y: 70, w: 240, text: title, fontSize: 32, color: "#ffffff", textAlign: "center" });
};

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 110,
  background: "#000000",
  setup(stage) {
    transitionSeries(stage, [
      { durationInFrames: 40, build: part("#aa3333", "One"), transition: fade({ durationInFrames: 10 }) },
      { durationInFrames: 30, build: part("#227744", "Two"), transition: crossfade({ durationInFrames: 10 }) },
      { durationInFrames: 30, build: part("#3355aa", "Three"), transition: slide({ durationInFrames: 10, push: true }) },
      { durationInFrames: 30, build: part("#aa8833", "Four"), transition: wipe({ durationInFrames: 10, direction: "left" }) },
      { durationInFrames: 20, build: part("#7733aa", "Five") },
    ]);
  },
});
