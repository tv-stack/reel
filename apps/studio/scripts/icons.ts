// The installed app's icons (`pnpm studio:icons`): the splash's mark, a film frame with a play
// triangle, in the dark theme's colors, drawn into PNGs by a headless Chrome. `icon.svg` for the
// browsers that take one, 192 and 512 pixel PNGs, a maskable 512 (the mark in the middle 60%, so
// any mask shape keeps it) and the 180 pixel touch icon. Written to apps/studio/public/icons.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome, launchChrome } from "../../../packages/reel/src/node/cdp.ts";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../public/icons");
const CANVAS = "#101010";
const INK = "#fafafa";

/** The mark on a square of `size`, the mark `share` of it wide, centered. */
function svg(size: number, share: number): string {
  const m = size * share;
  const k = m / 24;
  const at = (size - m) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<rect width="${size}" height="${size}" fill="${CANVAS}"/>` +
    `<g transform="translate(${at} ${at}) scale(${k})" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter">` +
    `<rect x="2" y="4" width="20" height="16"/><path d="M6 4v16M18 4v16M2 9h4M2 15h4M18 9h4M18 15h4"/>` +
    `<path d="M10.5 9.25L15 12l-4.5 2.75z" fill="${INK}" stroke="none"/></g></svg>`
  );
}

const icons: { name: string; size: number; share: number }[] = [
  { name: "icon-192.png", size: 192, share: 0.72 },
  { name: "icon-512.png", size: 512, share: 0.72 },
  { name: "icon-maskable-512.png", size: 512, share: 0.56 },
  { name: "apple-touch-icon.png", size: 180, share: 0.68 },
];

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "icon.svg"), svg(512, 0.72));
const browser = await launchChrome(findChrome());
try {
  const page = await browser.newPage();
  for (const icon of icons) {
    await page.navigate(`data:text/html,${encodeURIComponent(`<!doctype html><html><body style="margin:0;background:${CANVAS}">${svg(icon.size, icon.share)}</body></html>`)}`);
    writeFileSync(join(out, icon.name), await page.screenshot(icon.size, icon.size));
    process.stdout.write(`${icon.name}\n`);
  }
} finally {
  await browser.close();
}
