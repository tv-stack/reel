// End-to-end tests in headless Chromium through the CLI: a frame renders the same pixels however
// it is reached, sequences show at their frames, and a video has every frame. Skipped when no
// browser is found (REEL_CHROME, or Playwright's cache).
import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ALL_FORMATS, BufferSource, FilePathSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bundleModule } from "../src/node/bundle.ts";
import { findChrome, launchChrome } from "../src/node/cdp.ts";
import { serve } from "../src/node/server.ts";

const run = promisify(execFile);
const bin = fileURLToPath(new URL("../bin/reel.js", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));

function hasChrome(): boolean {
  try {
    findChrome();
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasChrome())("in the browser", () => {
  let dir = "";
  const reel = async (...args: string[]) => (await run(process.execPath, [bin, ...args], { cwd: dir })).stdout;
  const still = async (entry: string, frame: number, name: string, ...flags: string[]) => {
    await reel("still", entry, "--frame", String(frame), "-o", name, ...flags);
    return readFileSync(join(dir, name));
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "reel-test-"));
    copyFileSync(join(fixtures, "scene.ts"), join(dir, "scene.ts"));
    copyFileSync(join(fixtures, "solid.tsx"), join(dir, "solid.tsx"));
  });

  afterAll(async () => {
    await reel("stop").catch(() => {});
    // REEL_TEST_KEEP keeps the stills and the daemon's log (CI uploads them when a test fails).
    if (!process.env.REEL_TEST_KEEP) rmSync(dir, { recursive: true, force: true });
  });

  it("renders the same pixels for a frame in a new page and after other frames", async () => {
    const fresh = await still("scene.ts", 40, "a.png", "--no-daemon");
    // The daemon keeps one page: frame 40 after frames 10 and 59 must match the fresh page.
    await still("scene.ts", 10, "b.png");
    await still("scene.ts", 59, "c.png");
    const again = await still("scene.ts", 40, "d.png");
    expect(again.equals(fresh)).toBe(true);
    const other = await still("scene.ts", 10, "e.png");
    expect(other.equals(fresh)).toBe(false);
  }, 60_000);

  it("draws a Solid composition and its sequences frame by frame", async () => {
    const a = await still("solid.tsx", 45, "s1.png");
    await still("solid.tsx", 5, "s2.png");
    const b = await still("solid.tsx", 45, "s3.png");
    expect(b.equals(a)).toBe(true);
    // Frame 45 shows the second title and the late circle; frame 35 the second title only.
    const c = await still("solid.tsx", 35, "s4.png");
    expect(c.equals(a)).toBe(false);
  }, 60_000);

  it("renders every frame of a video in parallel segments", async () => {
    const out = join(dir, "v.mp4");
    await reel("render", "scene.ts", "-o", out, "--segments", "2", "--no-daemon");
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(out) });
    const track = await input.getPrimaryVideoTrack();
    expect(track).not.toBeNull();
    const stats = await track!.computePacketStats();
    expect(stats.packetCount).toBe(60);
    expect(track!.displayWidth).toBe(320);
    expect(await input.computeDuration()).toBeCloseTo(2, 1);
    input.dispose?.();
  }, 60_000);

  it("renders an MP4 inside a web page with @js-stack/reel/browser", async () => {
    const { code } = await bundleModule(join(fixtures, "page.ts"), fixtures);
    const server = await serve(code, null);
    const browser = await launchChrome(findChrome());
    try {
      const page = await browser.newPage();
      const upload = server.expectUpload("mp4");
      await page.navigate(`${server.url}?token=mp4`);
      // The page sets `reelDone` to "ok" or to its error: wait for it, so a failure does not hang.
      let done: string | undefined;
      while (!(done = await page.evaluate<string | undefined>("window.reelDone"))) {
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(done).toBe("ok");
      const file = await upload;
      const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(file) });
      const track = await input.getPrimaryVideoTrack();
      expect((await track!.computePacketStats()).packetCount).toBe(60);
      expect(await input.computeDuration()).toBeCloseTo(2, 1);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 60_000);
});
