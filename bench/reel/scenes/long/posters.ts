// Scene (b) at 60 s (1800 frames): the same 50 posters sliding, six times slower. For the
// parallel render measurements (bench/RESULTS.md, phase 3).
import { defineComposition } from "@js-stack/reel";
import posters from "../posters.ts";

export default defineComposition({ ...posters, durationInFrames: 1800 });
