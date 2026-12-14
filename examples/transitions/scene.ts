// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// Five parts in a row (@js-stack/reel/transitions), each handing over to the next with another
// transition: a fade through black, a crossfade, a slide that pushes, a wipe.
import { defineComposition, Easing, interpolate } from "@js-stack/reel";
import { crossfade, fade, slide, transitionSeries, wipe, type TransitionItem } from "@js-stack/reel/transitions";

const PARTS = [
  { title: "Fade", note: "out to black and in again", colors: ["#3a1c71", "#d76d77"] },
  { title: "Crossfade", note: "the next part fades in over this one", colors: ["#0f2027", "#2c5364"] },
  { title: "Slide", note: "the next part pushes this one out", colors: ["#134e5e", "#4a8c6f"] },
  { title: "Wipe", note: "an edge uncovers the next part", colors: ["#614385", "#516395"] },
  { title: "The end", note: "transitions from @js-stack/reel/transitions", colors: ["#232526", "#414345"] },
];

const part = (p: (typeof PARTS)[number]): TransitionItem["build"] => (s) => {
  s.node({ name: "background", w: 1920, h: 1080, color: p.colors[0], colorEnd: p.colors[1], gradient: "horizontal" });
  const title = s.node({ name: "title", x: 192, y: 420, w: 1536, text: p.title, fontSize: 120, fontWeight: 800, color: "#ffffff" });
  s.node({ name: "note", x: 192, y: 580, w: 1536, text: p.note, fontSize: 48, color: "#e6e6f0" });
  return (local) => {
    title.x = 192 + interpolate(local, [0, 30], [60, 0], { easing: Easing.out(Easing.cubic) });
  };
};

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 270,
  background: "#000000",
  setup(stage) {
    transitionSeries(stage, [
      { durationInFrames: 60, build: part(PARTS[0]!), transition: fade({ durationInFrames: 20 }) },
      { durationInFrames: 60, build: part(PARTS[1]!), transition: crossfade({ durationInFrames: 20 }) },
      { durationInFrames: 60, build: part(PARTS[2]!), transition: slide({ durationInFrames: 20, push: true, easing: Easing.inOut(Easing.quad) }) },
      { durationInFrames: 60, build: part(PARTS[3]!), transition: wipe({ durationInFrames: 20, direction: "right" }) },
      { durationInFrames: 110, build: part(PARTS[4]!) },
    ]);
  },
});
