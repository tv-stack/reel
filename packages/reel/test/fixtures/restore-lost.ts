// The scene of `restore.ts`, with the WebGL context lost and restored at the first frame drawn.
import { defineComposition } from "@js-stack/reel";
import { scene } from "./restore.ts";

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  setup: (stage) => scene(stage, true),
});
