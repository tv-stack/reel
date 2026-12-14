// The studio's reload time: from a file saved to its new frame on screen in `reel preview`. Copies
// the three scenes into bench/out/preview, starts the studio on them, opens it in headless
// Chromium, and for each scene changes its background color `--edits` times (each a real change
// of the bundle), reading the time the studio measured for each (`window.__studio.lastReload`).
// Prints the median per scene, and writes bench/out/preview.json.
//
//   node bench/preview.mjs [--edits 7] [--chrome /path/to/chrome]
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const bench = dirname(fileURLToPath(import.meta.url));
const root = join(bench, "..");
const { findChrome, launchChrome } = await import(join(root, "packages/reel/src/node/cdp.ts"));
const { values } = parseArgs({ options: { edits: { type: "string", default: "7" }, chrome: { type: "string" } } });
const EDITS = Number(values.edits);
const SCENES = ["title", "posters", "blur"];
const dir = join(bench, "out/preview");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const s of SCENES) copyFileSync(join(bench, "reel/scenes", `${s}.ts`), join(dir, `${s}.ts`));

const child = spawn(
  process.execPath,
  [join(root, "packages/reel/bin/reel.js"), "preview", ...SCENES.map((s) => `${s}.ts`), "--port", "0", "--no-check", "--json", "--public", join(bench, "reel/public")],
  { cwd: dir, stdio: ["ignore", "pipe", "inherit"] },
);
const { url } = await new Promise((resolve, reject) => {
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (d) => {
    out += d;
    if (out.includes("\n")) resolve(JSON.parse(out.split("\n")[0]));
  });
  child.on("exit", (code) => reject(new Error(`reel preview exited (${code})`)));
});

const browser = await launchChrome(values.chrome ?? process.env.REEL_CHROME ?? findChrome());
const page = await browser.newPage();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expression, ms = 30_000) => {
  const t0 = Date.now();
  for (;;) {
    const v = await page.evaluate(expression);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${expression}`);
    await sleep(20);
  }
};

const results = {};
try {
  for (const s of SCENES) {
    await page.navigate(`${url}?c=${s}.ts`);
    await until("window.__studio?.config && window.__studio.version >= 1");
    await page.evaluate("window.__studio.seek(150)");
    await sleep(500);
    const file = join(dir, `${s}.ts`);
    const source = readFileSync(file, "utf8");
    const times = [];
    for (let i = 1; i <= EDITS; i++) {
      const color = `#${(0x102030 + i * 0x050505).toString(16)}`;
      writeFileSync(file, source.replace(/background: "#[0-9a-f]+"/, `background: "${color}"`));
      const r = await until(`window.__studio.reloads.length === ${i} && window.__studio.lastReload`);
      if (r.frame !== 150) throw new Error(`${s}: the reload showed frame ${r.frame}, not 150`);
      times.push(r.ms);
      await sleep(300);
    }
    const sorted = times.toSorted((a, b) => a - b);
    results[s] = { median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1), times };
    console.log(`${s}: save to new frame ${results[s].median} ms median (${sorted.join(", ")})`);
  }
} finally {
  await browser.close();
  child.kill();
}
writeFileSync(join(bench, "out/preview.json"), JSON.stringify(results, null, 2));
