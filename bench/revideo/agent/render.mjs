// Run from bench/revideo: DISABLE_TELEMETRY=true REEL_CHROME=... node agent/render.mjs [out.mp4]
import { renderVideo } from "@revideo/renderer";
import { basename, dirname, resolve } from "node:path";

process.env.DISABLE_TELEMETRY = "true";
const [out = "agent/intro.mp4"] = process.argv.slice(2);
const outAbs = resolve(out);
await renderVideo({
  projectFile: "./agent/project.ts",
  settings: {
    outFile: basename(outAbs),
    outDir: dirname(outAbs),
    logProgress: false,
    puppeteer: { executablePath: process.env.REEL_CHROME, headless: "shell" },
    projectSettings: {
      exporter: { name: "@revideo/core/ffmpeg", options: { format: "mp4" } },
    },
  },
});
console.log(outAbs);
