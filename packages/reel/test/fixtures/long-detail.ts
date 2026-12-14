// The 10 s test scene with the encoder tuned for graphics and text (`content: "detail"`).
import { defineComposition } from "@js-stack/reel";
import scene from "./scene.ts";

export default defineComposition({ ...scene, durationInFrames: 300, content: "detail" });
