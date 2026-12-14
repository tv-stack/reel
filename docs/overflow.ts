// Checks that nothing on the docs site scrolls sideways: every page of docs/dist at widths from a
// small phone to a wide screen, and every element on it (code blocks, tables, the table of
// contents, media). An element fails when it reaches past the viewport's edge, or when its own
// content is wider than its box and it could scroll. Exits 1 with the list of failures.
//   node docs/overflow.ts            (after node docs/build.mjs; REEL_CHROME or Playwright's Chromium)
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome, launchChrome } from "../packages/reel/src/node/cdp.ts";
import { serve } from "../packages/reel/src/node/server.ts";

const dist = fileURLToPath(new URL("./dist", import.meta.url));
const WIDTHS = [320, 360, 390, 414, 600, 768, 860, 1024, 1180, 1280, 1440, 1920];

const pages: string[] = [];
const walk = (dir: string) => {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".html")) pages.push(relative(dist, p));
  }
};
walk(dist);
if (!pages.length) throw new Error("overflow: no pages in docs/dist (run node docs/build.mjs first)");

// Runs in the page: the elements that stick out, or whose content is wider than their box.
const probe = `(() => {
  const W = document.documentElement.clientWidth;
  const bad = [];
  const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).join(".") : "");
  const where = (el) => { const p = []; for (let e = el; e && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(name(e)); return p.join(" > "); };
  if (document.documentElement.scrollWidth > W) bad.push("the page is " + document.documentElement.scrollWidth + " px wide");
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const text = (el.textContent || "").trim().slice(0, 40);
    if (r.right > W + 0.5 || r.left < -0.5) bad.push(where(el) + " reaches x " + Math.round(r.left) + " to " + Math.round(r.right) + " (" + JSON.stringify(text) + ")");
    else if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).display !== "inline") bad.push(where(el) + " content " + el.scrollWidth + " px in " + el.clientWidth + " (" + JSON.stringify(text) + ")");
  }
  return bad;
})()`;

const server = await serve("", dist);
const browser = await launchChrome(findChrome(process.env.REEL_CHROME));
const failures: string[] = [];
try {
  const page = await browser.newPage();
  for (const width of WIDTHS) {
    await page.setViewport(width, 900);
    for (const p of pages) {
      await page.navigate(`${server.url}${p}`);
      const ok = await page.evaluate<boolean>(`!!document.querySelector("main, body > *")`);
      if (!ok) throw new Error(`overflow: ${p} did not load`);
      // Open every <details> (the menu, "On this page") so their contents are checked too.
      await page.evaluate(`document.querySelectorAll("details").forEach((d) => (d.open = true))`);
      for (const b of await page.evaluate<string[]>(probe)) failures.push(`${p} at ${width} px: ${b}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
if (failures.length) {
  console.error(failures.slice(0, process.env.OVERFLOW_ALL ? Infinity : 80).join("\n"));
  console.error(`overflow: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log(`overflow: ${pages.length} pages x ${WIDTHS.length} widths, nothing scrolls sideways`);
