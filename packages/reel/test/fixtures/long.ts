// The test scene at 10 s (300 frames: five groups of pictures), for parallel renders.
import { defineComposition } from "@js-stack/reel";
import scene from "./scene.ts";

export default defineComposition({ ...scene, durationInFrames: 300 });
