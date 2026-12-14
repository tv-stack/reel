// node render.mjs <title|posters|blur> <out.mp4> [ffmpeg|wasm]
// Renders one bench scene with Revideo. REEL_CHROME (or CHROME) points at the browser to use.
import { renderVideo } from "@revideo/renderer";
import { basename, dirname, resolve } from "node:path";

process.env.DISABLE_TELEMETRY = "true";
const [scene, out, exporter = "ffmpeg"] = process.argv.slice(2);
const executablePath = process.env.REEL_CHROME ?? process.env.CHROME;
const outAbs = resolve(out);
await renderVideo({
  projectFile: `./src/${scene}.ts`,
  settings: {
    outFile: basename(outAbs),
    outDir: dirname(outAbs),
    logProgress: false,
    puppeteer: { executablePath, headless: "shell", args: ["--use-angle=metal", "--enable-gpu"] },
    projectSettings: {
      exporter: exporter === "wasm" ? { name: "@revideo/core/wasm" } : { name: "@revideo/core/ffmpeg", options: { format: "mp4" } },
    },
  },
});
console.log(outAbs);
