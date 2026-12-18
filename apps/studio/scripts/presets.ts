// The pictures of the preset library (apps/studio/public/presets/<id>.jpg), rendered by reel itself:
// each preset's own code in a small composition over a plain backdrop, at a frame that shows it.
// Run after changing a preset: `pnpm studio:presets` (needs a Chrome, as every reel command does).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { presetCode, presets } from "../src/model/presets.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const out = join(root, "apps/studio/public/presets");
const work = mkdtempSync(join(tmpdir(), "reel-presets-"));
const reel = (...args: string[]) => execFileSync(process.execPath, [join(root, "packages/reel/bin/reel.js"), ...args], { cwd: work, stdio: "inherit" });
mkdirSync(out, { recursive: true });

const size = { width: 640, height: 360, fps: 30 };
try {
  for (const preset of presets()) {
    const length = Math.round(preset.seconds * size.fps) + 2;
    const made = presetCode(preset, { ...size, durationInFrames: length, at: preset.centered ? Math.floor(length / 2) : 0, name: preset.base });
    // The frame that shows it best: a block once it is in, a transition at its middle (a flash early).
    const at = made.from + Math.round(made.durationInFrames * (preset.id === "flash" ? 0.3 : preset.id === "subtitles" ? 0.1 : preset.kind === "transition" ? 0.4 : 0.6));
    const imports = new Map<string, Set<string>>();
    for (const i of made.imports) for (const n of i.names) imports.set(i.from, (imports.get(i.from) ?? new Set()).add(n));
    const file = join(work, `${preset.id}.ts`);
    writeFileSync(
      file,
      `${[...imports].map(([from, names]) => `import { ${[...names].join(", ")} } from ${JSON.stringify(from)};`).join("\n")}
import { defineComposition } from "@js-stack/reel";

export default defineComposition({
  width: ${size.width}, height: ${size.height}, fps: ${size.fps}, durationInFrames: ${length}, background: "#0d1321",
  setup(stage) {
    stage.node({ w: ${size.width}, h: ${size.height}, color: "#1d2d44", colorEnd: "#0d1321" });
    stage.node({ x: 40, y: 40, w: 220, h: 124, radius: 6, color: "#2b3f5c" });
    stage.node({ x: 380, y: 196, w: 220, h: 124, radius: 6, color: "#2b3f5c" });
${made.code.replaceAll("$stage", "stage").replace(/^/gm, "    ")}
  },
});
`,
    );
    reel("still", file, "--frame", String(at), "-o", join(out, `${preset.id}.jpg`), "--quality", "high");
  }
} finally {
  try {
    reel("stop");
  } catch {
    // No daemon left to stop.
  }
  rmSync(work, { recursive: true, force: true });
}
