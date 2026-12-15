// End-to-end tests in headless Chromium through the CLI: a frame renders the same pixels however
// it is reached, sequences show at their frames, and a video has every frame. Skipped when no
// browser is found (REEL_CHROME, or Playwright's cache).
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, FilePathSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bundleModule } from "../src/node/bundle.ts";
import { findChrome, launchChrome } from "../src/node/cdp.ts";
import { serve } from "../src/node/server.ts";

const run = promisify(execFile);
const bin = fileURLToPath(new URL("../bin/reel.js", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));

/** The pixels of a PNG as reel writes it (8 bits, RGB or RGBA, not interlaced). */
function pngPixels(png: Buffer): { width: number; height: number; channels: number; data: Uint8Array } {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = png[25] === 6 ? 4 : 3;
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") chunks.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[y * stride + x - channels]! : 0;
      const b = y > 0 ? data[(y - 1) * stride + x]! : 0;
      const c = x >= channels && y > 0 ? data[(y - 1) * stride + x - channels]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
      data[y * stride + x] = (row[x]! + pred) & 255;
    }
  }
  return { width, height, channels, data };
}

/** How two PNGs of one size differ: the share of pixels that differ and the largest channel step. */
function pngDiff(a: Buffer, b: Buffer): { share: number; max: number } {
  const x = pngPixels(a);
  const y = pngPixels(b);
  let pixels = 0;
  let max = 0;
  for (let i = 0; i < x.data.length; i += x.channels) {
    let d = 0;
    for (let k = 0; k < x.channels; k++) d = Math.max(d, Math.abs(x.data[i + k]! - y.data[i + k]!));
    if (d) pixels++;
    max = Math.max(max, d);
  }
  return { share: pixels / (x.width * x.height), max };
}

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
  /** Runs reel and returns its exit code and output, whatever the code. */
  const reelRaw = async (...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> => {
    try {
      const r = await run(process.execPath, [bin, ...args], { cwd: dir });
      return { code: 0, stdout: r.stdout, stderr: r.stderr };
    } catch (e) {
      const x = e as { code: number; stdout: string; stderr: string };
      return { code: x.code, stdout: x.stdout, stderr: x.stderr };
    }
  };
  const json = async (...args: string[]) => {
    const r = await reelRaw(...args, "--json");
    return { code: r.code, body: JSON.parse(r.stdout) };
  };
  const still = async (entry: string, frame: number, name: string, ...flags: string[]) => {
    await reel("still", entry, "--frame", String(frame), "-o", name, ...flags);
    return readFileSync(join(dir, name));
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "reel-test-"));
    copyFileSync(join(fixtures, "scene.ts"), join(dir, "scene.ts"));
    for (const f of ["solid.tsx", "solid-helpers.tsx", "solid-text.tsx", "react.tsx", "react-helpers.tsx", "react-text.tsx", "problems.ts", "blur.ts", "long.ts", "fade.ts", "layout.ts", "solid-layout.tsx", "react-layout.tsx", "motion.ts"]) copyFileSync(join(fixtures, f), join(dir, f));
    for (const f of ["clip.ts", "video.ts", "video-a.ts", "video-b.ts", "svg.ts", "charts.ts", "transitions.ts", "solid-transitions.tsx", "react-transitions.tsx", "content.ts", "solid-content.tsx", "react-content.tsx", "long-detail.ts"]) {
      copyFileSync(join(fixtures, f), join(dir, f));
    }
    cpSync(join(fixtures, "public"), join(dir, "public"), { recursive: true });
  });

  // The clip the video tests play: rendered by reel itself (videos are not kept in the repository).
  beforeAll(async () => {
    await reel("render", "clip.ts", "-o", "public/clip.mp4", "--no-daemon");
  }, 60_000);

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

  it("moves slowly by even steps, and draws text at rest on whole pixels", async () => {
    const out = join(dir, "motion.mp4");
    await reel("render", "motion.ts", "-o", out, "--bitrate", "40M");
    const { code } = await bundleModule(join(fixtures, "centroids.ts"), fixtures);
    const server = await serve(code, dir);
    const browser = await launchChrome(findChrome());
    let centroids: number[][] | string | undefined;
    try {
      const page = await browser.newPage();
      await page.navigate(`${server.url}?src=/motion.mp4&bands=4&band=64`);
      while (!(centroids = await page.evaluate<typeof centroids>("window.reelCentroids"))) await new Promise((wake) => setTimeout(wake, 100));
    } finally {
      await browser.close();
      await server.close();
    }
    expect(typeof centroids === "string" ? centroids : "ok").toBe("ok");
    // Each band's centroid moves 0.3 px a frame: the RMS of (step - 0.3) is under 0.05 px for the
    // text, the box, the image and the rounded box (whole-pixel drawing gave 0.46, 0.46, 0.21, 0.17).
    const deviation = (c: number[]) => {
      const steps = c.slice(1).map((x, i) => x - c[i]! - 0.3);
      return Math.sqrt(steps.reduce((a, d) => a + d * d, 0) / steps.length);
    };
    const rms = (centroids as number[][]).map(deviation);
    expect((centroids as number[][]).map((c) => c.length)).toEqual([60, 60, 60, 60]);
    for (const [i, name] of ["text", "box", "image", "rounded box"].entries()) expect(rms[i], name).toBeLessThan(0.05);
    rmSync(out);

    // At rest, a text placed between pixels (x = 40.4) is drawn on the whole pixel (x = 40): the
    // same pixels as the same text at x = 340.
    const png = pngPixels(await still("motion.ts", 30, "rest.png"));
    const crop = (x0: number) => {
      const rows: number[] = [];
      for (let y = 256; y < 320; y++) for (let x = x0; x < x0 + 200; x++) for (let k = 0; k < 3; k++) rows.push(png.data[(y * png.width + x) * png.channels + k]!);
      return rows;
    };
    const between = crop(40);
    expect(between.some((v) => v > 200)).toBe(true);
    expect(between).toEqual(crop(340));
    // A moving frame is the same drawn first in a new page or after other frames.
    const fresh = await still("motion.ts", 20, "m-a.png", "--no-daemon");
    await still("motion.ts", 45, "m-b.png");
    expect((await still("motion.ts", 20, "m-c.png")).equals(fresh)).toBe(true);
  }, 90_000);

  /** The video packets of an MP4: their bytes' hash, key flag, timestamp and duration (µs). */
  const packets = async (file: string) => {
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(file) });
    const track = (await input.getPrimaryVideoTrack())!;
    const out: { hash: string; key: boolean; t: number; d: number }[] = [];
    for await (const p of new EncodedPacketSink(track).packets()) {
      out.push({ hash: createHash("sha1").update(p.data).digest("hex"), key: p.type === "key", t: Math.round(p.timestamp * 1e6), d: Math.round(p.duration * 1e6) });
    }
    input.dispose?.();
    return out;
  };

  /** The GPU's renderer name as WebGL reports it (SwiftShader on machines without a GPU). */
  let gpuName: string | undefined;
  const gpu = async (): Promise<string> => {
    if (gpuName !== undefined) return gpuName;
    const browser = await launchChrome(findChrome());
    try {
      const page = await browser.newPage();
      gpuName = await page.evaluate<string>(
        `(() => { const gl = document.createElement("canvas").getContext("webgl"); const x = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })()`,
      );
    } finally {
      await browser.close();
    }
    return gpuName;
  };

  it("joins runs encoded in parallel pages into one file that plays, without encoding again", async () => {
    const out = join(dir, "long3.mp4");
    const r = await json("render", "long.ts", "-o", out, "--deterministic", "--concurrency", "3", "--no-daemon");
    // 10 s: two fixed runs, each in a fresh page, both at once.
    expect(r.body.report).toMatchObject({ frames: 300, concurrency: 2, pages: 2, segments: 1, deterministic: true });
    const list = await packets(out);
    // Every frame, at its time, each lasting one frame; a key frame every 2 s (where runs join).
    expect(list.length).toBe(300);
    list.forEach((p, i) => {
      expect(p.t).toBe(Math.round((i * 1e6) / 30));
      expect(p.d).toBe(Math.round(1e6 / 30));
      expect(p.key).toBe(i % 60 === 0);
    });
    // The browser's own decoder plays every frame of the joined file.
    const { code } = await bundleModule(join(fixtures, "decode.ts"), fixtures);
    const server = await serve(code, dir);
    const browser = await launchChrome(findChrome());
    let renderer = "";
    try {
      const page = await browser.newPage();
      await page.navigate(`${server.url}?src=/long3.mp4`);
      renderer = await page.evaluate<string>(
        `(() => { const gl = document.createElement("canvas").getContext("webgl"); const x = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); })()`,
      );
      let decoded: { frames: number; timestamps: number[]; width: number } | string | undefined;
      while (!(decoded = await page.evaluate<typeof decoded>("window.reelDecoded"))) await new Promise((wake) => setTimeout(wake, 100));
      expect(typeof decoded === "string" ? decoded : "ok").toBe("ok");
      const d = decoded as { frames: number; timestamps: number[]; width: number };
      expect(d.frames).toBe(300);
      expect(d.width).toBe(320);
      expect(d.timestamps).toEqual(list.map((p) => p.t));
      gpuName = renderer;
    } finally {
      await browser.close();
      await server.close();
    }
    const sha = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex");
    // SwiftShader, Chrome's rasterizer on machines without a GPU (CI), now and then rounds a band
    // of this scene's gradient differently on one frame (frame 122, from the same GL calls: the
    // per-frame pixel hashes were compared). That frame's group of pictures then differs. On a GPU
    // the files must be the same bytes; on SwiftShader, everything but that one group must be.
    const software = /swiftshader/i.test(renderer);
    const same = async (file: string) => {
      if (!software) return expect(sha(file)).toBe(sha(out));
      const a = await packets(file);
      expect(a.map((p) => [p.t, p.key])).toEqual(list.map((p) => [p.t, p.key]));
      const differ = a.flatMap((p, i) => (p.hash === list[i]!.hash ? [] : [i]));
      const groups = new Set(differ.map((i) => Math.floor(i / 60)));
      expect(groups.size, `differing packets: ${differ.join(",")}`).toBeLessThanOrEqual(1);
    };
    // The same file again, and with one page at a time: deterministic runs do not depend on
    // --concurrency.
    const again = join(dir, "long3b.mp4");
    await reel("render", "long.ts", "-o", again, "--deterministic", "--concurrency", "3", "--no-daemon");
    await same(again);
    const one = join(dir, "long1.mp4");
    const single = await json("render", "long.ts", "-o", one, "--deterministic", "--concurrency", "1", "--no-daemon");
    expect(single.body.report).toMatchObject({ concurrency: 1, pages: 2 });
    await same(one);
    // Through a daemon whose page already drew and encoded: still the same file (fresh pages).
    await still("long.ts", 10, "long-warm.png");
    await reel("render", "long.ts", "-o", join(dir, "warm.mp4"), "--frames", "0:60");
    const daemon = join(dir, "long-daemon.mp4");
    const viaDaemon = await json("render", "long.ts", "-o", daemon, "--deterministic");
    expect(viaDaemon.body.daemon).toBe(true);
    await same(daemon);
    // The default (one page, three encoders): the same frames and times, not promised the same bytes.
    const fast = join(dir, "long-fast.mp4");
    const quick = await json("render", "long.ts", "-o", fast, "--concurrency", "3", "--no-daemon");
    expect(quick.body.report).toMatchObject({ concurrency: 3, pages: 1, segments: 3, deterministic: false });
    const fastList = await packets(fast);
    expect(fastList.map((p) => p.t)).toEqual(list.map((p) => p.t));
    expect(fastList.map((p) => p.key)).toEqual(list.map((p) => p.key));
    for (const f of [out, again, one, daemon, fast, join(dir, "warm.mp4")]) rmSync(f);
  }, 180_000);

  it("tunes the encoder for detail (--content or the composition's content) and stays deterministic", async () => {
    const sha = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex");
    const software = /swiftshader/i.test(await gpu());
    const out = join(dir, "detail2.mp4");
    const r = await json("render", "long-detail.ts", "-o", out, "--deterministic", "--concurrency", "2", "--no-daemon");
    expect(r.body.report).toMatchObject({ frames: 300, deterministic: true, content: "detail" });
    const list = await packets(out);
    expect(list.length).toBe(300);
    // As in the test above: on SwiftShader one group of pictures may differ now and then.
    const same = async (file: string) => {
      if (!software) return expect(sha(file)).toBe(sha(out));
      const a = await packets(file);
      expect(a.map((p) => [p.t, p.key])).toEqual(list.map((p) => [p.t, p.key]));
      const groups = new Set(a.flatMap((p, i) => (p.hash === list[i]!.hash ? [] : [Math.floor(i / 60)])));
      expect(groups.size).toBeLessThanOrEqual(1);
    };
    // The flag on a composition without `content`, one page at a time: the same file.
    const flag = join(dir, "detail1.mp4");
    const byFlag = await json("render", "long.ts", "-o", flag, "--content", "detail", "--deterministic", "--concurrency", "1", "--no-daemon");
    expect(byFlag.body.report).toMatchObject({ content: "detail", pages: 2 });
    await same(flag);
    // Through the daemon: the same file.
    const daemon = join(dir, "detail-daemon.mp4");
    const viaDaemon = await json("render", "long-detail.ts", "-o", daemon, "--deterministic");
    expect(viaDaemon.body).toMatchObject({ daemon: true, report: { content: "detail" } });
    await same(daemon);
    // The flag wins over the composition: --content default encodes as without it.
    const plain = join(dir, "detail-default.mp4");
    const byDefault = await json("render", "long-detail.ts", "-o", plain, "--content", "default", "--deterministic", "--no-daemon");
    expect(byDefault.body.report.content).toBe("default");
    expect(sha(plain)).not.toBe(sha(out));
    const bad = await json("render", "long.ts", "--content", "sharp", "--no-daemon");
    expect(bad.code).toBe(2);
    expect(bad.body.error.code).toBe("usage");
    for (const f of [out, flag, daemon, plain]) rmSync(f);
  }, 180_000);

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

  it("renders an MP4 inside a web page with @js-stack/reel/browser, and lays out with /layout", async () => {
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
      // @js-stack/reel/layout in a page: the text block's middle is the poster's.
      const placed = await page.evaluate<{ poster: number; block: number }>("window.reelLayout");
      expect(placed.block).toBeCloseTo(placed.poster, 3);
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

  it("draws a contact sheet of evenly spaced frames, labelled", async () => {
    const { code, body } = await json("sheet", "scene.ts", "--count", "6", "-o", "sheet.png");
    expect(code).toBe(0);
    expect(body.ok).toBe(true);
    expect(body.frames).toEqual([0, 12, 24, 35, 47, 59]);
    expect(body.columns).toBe(3);
    // 3 x 2 tiles of 480 x 270 with 6 px gaps.
    const png = readFileSync(join(dir, "sheet.png"));
    expect(png.readUInt32BE(16)).toBe(3 * 480 + 4 * 6);
    expect(png.readUInt32BE(20)).toBe(2 * 270 + 3 * 6);
    const list = await json("sheet", "scene.ts", "--frames", "5,50", "--tile-width", "160", "-o", "two.png");
    expect(list.body.frames).toEqual([5, 50]);
  }, 60_000);

  it("passes reel check on every example in examples/", async () => {
    const examples = fileURLToPath(new URL("../../../examples/", import.meta.url));
    const to = join(dir, "examples");
    cpSync(examples, to, { recursive: true, filter: (src) => !src.includes("/public") });
    const entries: string[] = [];
    for (const name of readdirSync(to)) {
      const folder = join(to, name);
      if (!statSync(folder).isDirectory()) continue;
      // Music and images are made by the example's own scripts.
      const tools = join(folder, "tools");
      if (existsSync(tools)) for (const t of readdirSync(tools)) await run(process.execPath, [join(tools, t)], { env: { ...process.env, REEL_BIN: bin } });
      const entry = ["scene.ts", "scene.tsx"].find((f) => existsSync(join(folder, f)));
      if (entry) entries.push(`examples/${name}/${entry}`);
    }
    expect(entries.length).toBeGreaterThanOrEqual(6);
    for (const e of entries) {
      const { code, body } = await json("check", e);
      expect(body.problems, e).toEqual([]);
      expect(code, e).toBe(0);
    }
  }, 180_000);

  it("finds nothing wrong in a clean composition", async () => {
    const { code, body } = await json("check", "scene.ts");
    expect(code).toBe(0);
    expect(body.ok).toBe(true);
    expect(body.problems).toEqual([]);
    expect(body.frames.checked).toBeGreaterThan(10);
    // A fade to black through a cover dims dark text on a light badge: a fade, not low contrast.
    const fade = await json("check", "fade.ts");
    expect(fade.body.problems).toEqual([]);
  }, 60_000);

  it("reports every problem code of `reel check` with its place and a fix", async () => {
    const { code, body } = await json("check", "problems.ts");
    expect(code).toBe(1);
    expect(body.ok).toBe(false);
    const codes = new Set(body.problems.map((p: { code: string }) => p.code));
    for (const c of [
      "asset-failed",
      "asset-missing",
      "nondeterministic",
      "text-overflow",
      "text-too-tall",
      "text-wrapped",
      "text-orphan",
      "text-overlap",
      "text-unsafe",
      "text-too-small",
      "low-contrast",
      "font-missing",
      "offscreen",
      "empty-frame",
      "audio-out-of-range",
      "line-height-small",
      "text-covered",
      "off-center",
      "video-ended",
    ]) {
      expect(codes, c).toContain(c);
    }
    for (const p of body.problems) {
      expect(typeof p.message).toBe("string");
      expect(typeof p.suggestion).toBe("string");
      expect(["error", "warning", "info"]).toContain(p.severity);
    }
    const cut = body.problems.find((p: { code: string }) => p.code === "text-overflow");
    expect(cut.element.path).toBe("all > cut");
    expect(cut.file).toBe("problems.ts");
    expect(cut.calledFrom).toEqual(["problems.ts:19"]);
    expect(cut.frames).toEqual([0, 59]);
    expect(cut.ranges).toEqual([[0, 15], [40, 59]]);
    const empty = body.problems.find((p: { code: string }) => p.code === "empty-frame");
    expect(empty.frames).toEqual([20, 35]);
    const clock = body.problems.find((p: { code: string }) => p.code === "nondeterministic");
    expect(clock.line).toBe(39);
    // The card covers the heading only once it has grown: from a later frame, both named.
    const covered = body.problems.filter((p: { code: string }) => p.code === "text-covered");
    expect(covered.length).toBe(1);
    expect(covered[0].element.path).toBe("all > card");
    expect(covered[0].other).toMatchObject({ path: "all > heading", file: "problems.ts" });
    expect(covered[0].file).toBe("problems.ts");
    expect(covered[0].frames[0]).toBeGreaterThan(5);
    expect(covered[0].frames[1]).toBe(59);
    // The sticker over "badge" has allowOverlap: not reported.
    expect(JSON.stringify(body.problems)).not.toContain("sticker");
    // The clip at twice its speed ends at frame 29 and is shown after it.
    const ended = body.problems.find((p: { code: string }) => p.code === "video-ended");
    expect(ended).toMatchObject({ severity: "warning", element: { path: "all > ended clip" }, file: "problems.ts" });
    expect(ended.frames[0]).toBeGreaterThanOrEqual(30);
    const squashed = body.problems.find((p: { code: string }) => p.code === "line-height-small");
    expect(squashed).toMatchObject({ severity: "error", element: { path: "all > squashed" } });
    expect(squashed.suggestion).toContain("lineHeight: 18");
    // The two lines left of the poster, placed by eye: about 25 px above its middle.
    const off = body.problems.find((p: { code: string }) => p.code === "off-center");
    expect(off).toMatchObject({ severity: "info", element: { path: "all > plot" }, other: { path: "all > poster" } });
    expect(off.message).toMatch(/ 2[56] px above/);
    // Readable text, with --strict counting warnings.
    const text = await reelRaw("check", "problems.ts");
    expect(text.stdout).toContain("error    text-overflow");
    expect(text.stdout).toContain("fix: ");
  }, 60_000);

  it("prints errors as JSON with a stable code, a hint and the source line", async () => {
    writeFileSync(
      join(dir, "throws.ts"),
      `import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: 64, height: 64, fps: 30, durationInFrames: 10,\n  setup() {\n    throw new Error("no luck");\n  } });\n`,
    );
    writeFileSync(join(dir, "odd.ts"), `import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: 63, height: 64, fps: 30, durationInFrames: 10, setup() {} });\n`);
    writeFileSync(join(dir, "syntax.ts"), `export default {\n  width: 64,,\n};\n`);
    const missing = await json("still", "nope.ts");
    expect(missing.code).toBe(1);
    expect(missing.body).toMatchObject({ ok: false, error: { code: "entry-not-found" } });
    expect(typeof missing.body.error.hint).toBe("string");
    const setup = await json("still", "throws.ts");
    expect(setup.body.error).toMatchObject({ code: "setup-failed", message: "no luck", file: "throws.ts", line: 4 });
    const odd = await json("still", "odd.ts");
    expect(odd.body.error).toMatchObject({ code: "composition-invalid", file: "odd.ts", line: 2 });
    const syntax = await json("still", "syntax.ts");
    expect(syntax.body.error).toMatchObject({ code: "bundle-failed", file: "syntax.ts", line: 2 });
    const usage = await json("frobnicate");
    expect(usage.code).toBe(2);
    expect(usage.body.error.code).toBe("usage");
    const output = await json("still", "scene.ts", "-o", "frame.gif");
    expect(output.body.error.code).toBe("output-invalid");
    // `reel check` reports a composition that fails to start as a problem, in the same shape.
    const check = await json("check", "throws.ts");
    expect(check.body.problems[0]).toMatchObject({ code: "setup-failed", severity: "error", file: "throws.ts", line: 4 });
    // Without --json: one line with the code and the place, then the hint, on stderr.
    const plain = await reelRaw("still", "throws.ts");
    expect(plain.stderr).toContain("reel: error [setup-failed] (throws.ts:4:11): no luck");
    expect(plain.stderr).toContain("hint: ");
  }, 60_000);

  it("plays a clip inside the video on the frame that matches, the same however it is reached", async () => {
    // Frame 45 of the clip from its start and frame 15 of it from 0.5 s at twice its speed: the
    // same picture (1.5 s into the file). Another frame differs.
    const a = await still("video-a.ts", 45, "va45.png");
    const b = await still("video-b.ts", 15, "vb15.png");
    expect(b.equals(a)).toBe(true);
    expect((await still("video-a.ts", 20, "va20.png")).equals(a)).toBe(false);
    // In a fresh page and after other frames in the daemon's page: the same pixels.
    const fresh = await still("video.ts", 40, "v40a.png", "--no-daemon");
    await still("video.ts", 10, "v10.png");
    await still("video.ts", 55, "v55.png");
    const warm = await still("video.ts", 40, "v40b.png");
    expect(warm.equals(fresh)).toBe(true);
  }, 90_000);

  it("renders a video with clips in it to the same bytes every time, with their sound", async () => {
    const one = join(dir, "clips1.mp4");
    const two = join(dir, "clips2.mp4");
    const r = await json("render", "video.ts", "-o", one, "--deterministic", "--no-daemon");
    expect(r.body.report).toMatchObject({ frames: 60, deterministic: true });
    expect(r.body.report.audio).toBeTruthy();
    await reel("render", "video.ts", "-o", two, "--deterministic", "--concurrency", "1");
    const sha = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex");
    expect(sha(two)).toBe(sha(one));
    // The default (encoders at once in one page): every frame.
    const fast = join(dir, "clips3.mp4");
    await reel("render", "video.ts", "-o", fast, "--concurrency", "2");
    expect((await packets(fast)).length).toBe(60);
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(one) });
    expect(await input.getPrimaryAudioTrack()).not.toBeNull();
    input.dispose?.();
    for (const f of [one, two, fast]) rmSync(f);
  }, 120_000);

  it("draws SVG and vector shapes, rasterized the same in every page", async () => {
    const fresh = await still("svg.ts", 30, "svg30a.png", "--no-daemon");
    await still("svg.ts", 59, "svg59.png");
    const warm = await still("svg.ts", 30, "svg30b.png");
    expect(warm.equals(fresh)).toBe(true);
    expect((await still("svg.ts", 10, "svg10.png")).equals(fresh)).toBe(false);
    const { body } = await json("check", "svg.ts");
    expect(body.problems).toEqual([]);
  }, 60_000);

  it("grows charts in, with every label and value seen by reel check", async () => {
    const { body } = await json("check", "charts.ts");
    expect(body.problems).toEqual([]);
    const start = await still("charts.ts", 0, "chart0.png");
    const end = await still("charts.ts", 59, "chart59.png");
    expect(end.equals(start)).toBe(false);
    // Two new pages draw the same bytes. The daemon's page reached frame 59 after the frames of
    // `reel check`, so the chart's rasters sit elsewhere in its atlas: on a GPU still the same
    // bytes, while SwiftShader (CI) may round a few sampled edges by a step or two.
    const fresh = await still("charts.ts", 59, "chart59b.png", "--no-daemon");
    expect((await still("charts.ts", 59, "chart59c.png", "--no-daemon")).equals(fresh)).toBe(true);
    if (!fresh.equals(end)) {
      const diff = pngDiff(fresh, end);
      expect(diff.share, JSON.stringify(diff)).toBeLessThan(0.002);
      expect(diff.max, JSON.stringify(diff)).toBeLessThanOrEqual(8);
    }
    // A text that does not fit in a chart is reported like any other.
    writeFileSync(
      join(dir, "chart-tight.ts"),
      readFileSync(join(dir, "charts.ts"), "utf8").replace('{ label: "North", value: 120 }', '{ label: "North and the far north", value: 120 }'),
    );
    const tight = await json("check", "chart-tight.ts");
    expect(tight.body.problems.map((p: { element?: { name?: string } }) => p.element?.name)).toContain("bar chart label North and the far north");
  }, 60_000);

  it("hands over between parts with each transition, the same on the stage, in Solid and in React", async () => {
    for (const f of ["transitions.ts", "solid-transitions.tsx", "react-transitions.tsx"]) {
      const { body } = await json("check", f);
      expect(body.problems, f).toEqual([]);
    }
    // The middle of a fade, a crossfade, a pushing slide and a wipe.
    for (const frame of [35, 55, 75, 95]) {
      const stage = await still("transitions.ts", frame, "tr-stage.png");
      const solid = await still("solid-transitions.tsx", frame, "tr-solid.png");
      const react = await still("react-transitions.tsx", frame, "tr-react.png");
      expect(solid.equals(stage), `solid ${frame}`).toBe(true);
      expect(react.equals(stage), `react ${frame}`).toBe(true);
    }
  }, 90_000);

  it("places charts, clips and SVG in Solid and React with <StageNode>, as on the stage", async () => {
    for (const frame of [5, 30, 59]) {
      const stage = await still("content.ts", frame, "ct-stage.png");
      const solid = await still("solid-content.tsx", frame, "ct-solid.png");
      const react = await still("react-content.tsx", frame, "ct-react.png");
      expect(solid.equals(stage), `solid ${frame}`).toBe(true);
      expect(react.equals(stage), `react ${frame}`).toBe(true);
    }
  }, 90_000);

  it("renders charts, clips and SVG inside a web page with @js-stack/reel/browser", async () => {
    const { code } = await bundleModule(join(fixtures, "page-content.ts"), fixtures);
    const server = await serve(code, join(dir, "public"));
    const browser = await launchChrome(findChrome());
    try {
      const page = await browser.newPage();
      const upload = server.expectUpload("content");
      await page.navigate(`${server.url}?token=content`);
      let done: string | undefined;
      while (!(done = await page.evaluate<string | undefined>("window.reelDone"))) await new Promise((r) => setTimeout(r, 100));
      expect(done).toBe("ok");
      const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(await upload) });
      const track = await input.getPrimaryVideoTrack();
      expect((await track!.computePacketStats()).packetCount).toBe(60);
    } finally {
      await browser.close();
      await server.close();
    }
  }, 60_000);

  it("blurs an image with a radius that changes per frame", async () => {
    const sharp = await still("blur.ts", 0, "blur0.png");
    const soft = await still("blur.ts", 59, "blur59.png");
    expect(soft.equals(sharp)).toBe(false);
    // Within one page a frame is exact however it is reached.
    const first = await still("blur.ts", 30, "blur30a.png");
    await still("blur.ts", 10, "blur10.png");
    const again = await still("blur.ts", 30, "blur30b.png");
    expect(again.equals(first)).toBe(true);
    // And in other browser processes: the blurs are integer arithmetic in JavaScript, and images
    // reach the atlas in the order they were asked for.
    const other = await still("blur.ts", 30, "blur30c.png", "--no-daemon");
    const third = await still("blur.ts", 30, "blur30d.png", "--no-daemon");
    expect(other.equals(first)).toBe(true);
    expect(third.equals(first)).toBe(true);
  }, 60_000);

  // The adapters share one suite: each fixture exists for both, with the same scene.
  describe.each(["solid", "react"])("the %s adapter", (adapter) => {
    it("draws a composition and its sequences frame by frame", async () => {
      const a = await still(`${adapter}.tsx`, 45, `${adapter}1.png`);
      await still(`${adapter}.tsx`, 5, `${adapter}2.png`);
      const b = await still(`${adapter}.tsx`, 45, `${adapter}3.png`);
      expect(b.equals(a)).toBe(true);
      // Frame 45 shows the second title and the late circle; frame 35 the second title only.
      const c = await still(`${adapter}.tsx`, 35, `${adapter}4.png`);
      expect(c.equals(a)).toBe(false);
    }, 60_000);

    it("loops, freezes and fades with the helpers", async () => {
      const a = await still(`${adapter}-helpers.tsx`, 5, `${adapter}-h5.png`);
      const b = await still(`${adapter}-helpers.tsx`, 25, `${adapter}-h25.png`);
      const c = await still(`${adapter}-helpers.tsx`, 15, `${adapter}-h15.png`);
      // The loop repeats every 20 frames, and the frozen mover and bar never change.
      expect(b.equals(a)).toBe(true);
      expect(c.equals(a)).toBe(false);
    }, 60_000);

    it("reports texts to `reel check`, wrapped ones included, with their names", async () => {
      const { body } = await json("check", `${adapter}-text.tsx`);
      const wrapped = body.problems.filter((p: { code: string }) => p.code === "text-wrapped");
      expect(wrapped).toHaveLength(1);
      expect(wrapped[0].element.text).toBe("A title that wraps unasked");
      // The named caption wraps on purpose (`wrap`): no text-wrapped for it.
      const named = body.problems.filter((p: { element?: { name?: string } }) => p.element?.name === "caption");
      expect(named.map((p: { code: string }) => p.code)).not.toContain("text-wrapped");
      expect(body.problems.map((p: { code: string }) => p.code)).not.toContain("text-overflow");
    }, 60_000);

    it("renders a video", async () => {
      const out = join(dir, `${adapter}.mp4`);
      await reel("render", `${adapter}.tsx`, "-o", out);
      expect((await packets(out)).length).toBe(60);
      rmSync(out);
    }, 60_000);
  });

  it("places nodes with @js-stack/reel/layout the same way from TypeScript, Solid and React", async () => {
    const plain = await still("layout.ts", 0, "layout-ts.png");
    for (const adapter of ["solid", "react"]) {
      const other = await still(`${adapter}-layout.tsx`, 0, `layout-${adapter}.png`);
      expect(other.equals(plain), adapter).toBe(true);
      const { body } = await json("check", `${adapter}-layout.tsx`);
      expect(body.problems, adapter).toEqual([]);
    }
    // The block is centered on the poster: no off-center, nothing else.
    const { body } = await json("check", "layout.ts");
    expect(body.problems).toEqual([]);
  }, 60_000);

  it("checks and draws the contact sheet in one call (check --sheet)", async () => {
    const { code, body } = await json("check", "problems.ts", "--sheet", "-o", "check-sheet.jpg", "--count", "4");
    expect(code).toBe(1);
    expect(body.problems.length).toBeGreaterThan(5);
    expect(body.sheet.output).toBe("check-sheet.jpg");
    // Four frames spread over the video, and the first frame of each error and warning.
    expect(body.sheet.frames).toEqual(expect.arrayContaining([0, 20, 39, 59]));
    expect(body.sheet.problemFrames.length).toBeGreaterThan(0);
    for (const f of body.sheet.problemFrames) expect(body.sheet.frames).toContain(f);
    const jpg = readFileSync(join(dir, "check-sheet.jpg"));
    expect(jpg.subarray(0, 2).toString("hex")).toBe("ffd8");
    const text = await reelRaw("check", "scene.ts", "--sheet");
    expect(text.stdout).toMatch(/sheet: out\/scene-sheet\.jpg \(12 frames: 0, /);
  }, 60_000);

  it("draws the same pixels with Solid and with React", async () => {
    for (const [name, frame] of [["", 45], ["", 12], ["-helpers", 15], ["-text", 0]] as const) {
      const solid = await still(`solid${name}.tsx`, frame, "same-solid.png");
      const react = await still(`react${name}.tsx`, frame, "same-react.png");
      expect(react.equals(solid), `${name} ${frame}`).toBe(true);
    }
  }, 60_000);

  it("makes a project from each template that checks clean and renders", async () => {
    const list = await json("init", "--list");
    expect(list.body.templates.map((t: { name: string }) => t.name).toSorted()).toEqual(["film", "showcase", "stats", "title", "trailer"]);
    for (const t of ["title", "film", "showcase", "trailer", "stats"]) {
      const made = await json("init", `tpl-${t}`, "--template", t);
      expect(made.code).toBe(0);
      expect(made.body.files).toContain("scene.ts");
      const checked = await json("check", `tpl-${t}/scene.ts`);
      // No errors or warnings (an info, like a lone word on a wrapped line, depends on the fonts).
      expect(checked.body.problems.filter((p: { severity: string }) => p.severity !== "info"), t).toEqual([]);
      const shot = await json("still", `tpl-${t}/scene.ts`, "--frame", "60", "-o", `tpl-${t}.png`);
      expect(shot.body.ok).toBe(true);
    }
    // The film template keeps a poster the folder already has, and checks clean with it.
    mkdirSync(join(dir, "tpl-mine/public"), { recursive: true });
    copyFileSync(join(fixtures, "public/photo.jpg"), join(dir, "tpl-mine/public/poster.jpg"));
    const mine = await json("init", "tpl-mine", "--template", "film");
    expect(mine.body.kept).toEqual(["public/poster.jpg"]);
    expect(readFileSync(join(dir, "tpl-mine/public/poster.jpg")).equals(readFileSync(join(fixtures, "public/photo.jpg")))).toBe(true);
    const film = await json("check", "tpl-mine/scene.ts");
    expect(film.body.problems).toEqual([]);
    const again = await json("init", "tpl-title", "--template", "title");
    expect(again.body.error.code).toBe("target-not-empty");
    const bad = await json("init", "tpl-x", "--template", "nope");
    expect(bad.body.error.code).toBe("template-not-found");
    // The trailer's music is in its video.
    const out = join(dir, "trailer.mp4");
    await reel("render", "tpl-trailer/scene.ts", "-o", out, "--frames", "0:30");
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(out) });
    expect(await input.getPrimaryAudioTrack()).not.toBeNull();
    input.dispose?.();
    rmSync(out);
  }, 120_000);

  it("previews in the studio, reloads on a save on the same frame, and marks check problems", async () => {
    copyFileSync(join(fixtures, "scene.ts"), join(dir, "studio.ts"));
    const child = spawn(process.execPath, [bin, "preview", "studio.ts", "solid-text.tsx", "--port", "0", "--json"], { cwd: dir });
    const browser = await launchChrome(findChrome());
    try {
      const started = await new Promise<{ url: string; compositions: { name: string }[] }>((resolve, reject) => {
        let out = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (d: string) => {
          out += d;
          if (out.includes("\n")) resolve(JSON.parse(out.split("\n")[0]!));
        });
        child.on("exit", (code) => reject(new Error(`reel preview exited (${code})`)));
      });
      expect(started.compositions.map((c) => c.name)).toEqual(["studio.ts", "solid-text.tsx"]);
      const page = await browser.newPage();
      const until = async <T>(expression: string, ms = 20_000): Promise<T> => {
        const t0 = Date.now();
        for (;;) {
          const v = await page.evaluate<T>(expression);
          if (v) return v;
          if (Date.now() - t0 > ms) throw new Error(`timed out: ${expression}`);
          await new Promise((wake) => setTimeout(wake, 50));
        }
      };
      await page.navigate(`${started.url}?c=studio.ts`);
      await until("window.__studio?.config && window.__studio.version === 1");
      await page.evaluate("window.__studio.seek(40)");
      await new Promise((wake) => setTimeout(wake, 300));
      const before = await page.screenshot(800, 500);
      // A save: the new version is bundled, loads behind the old one, draws frame 40 and is swapped in.
      writeFileSync(join(dir, "studio.ts"), readFileSync(join(dir, "studio.ts"), "utf8").replace("#101820", "#802010"));
      const reload = await until<{ version: number; ms: number; frame: number }>("window.__studio.lastReload");
      expect(reload.version).toBe(2);
      expect(reload.frame).toBe(40);
      expect(reload.ms).toBeGreaterThan(0);
      expect(await page.evaluate("window.__studio.frame")).toBe(40);
      await new Promise((wake) => setTimeout(wake, 200));
      expect((await page.screenshot(800, 500)).equals(before)).toBe(false);
      // The check's problems reach the studio with their frames.
      await page.navigate(`${started.url}?c=solid-text.tsx`);
      const codes = await until<string[]>("window.__studio?.problems?.problems.map((p) => p.code)", 40_000);
      expect(codes).toContain("text-wrapped");
      // A step with the keys moves one frame.
      await until("window.__studio.config");
      await page.evaluate("dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))");
      expect(await page.evaluate("window.__studio.frame")).toBe(1);
    } finally {
      await browser.close();
      child.kill();
    }
  }, 90_000);

  it("draws a still again when a file of the composition changes (--watch)", async () => {
    copyFileSync(join(fixtures, "scene.ts"), join(dir, "watched.ts"));
    const child = spawn(process.execPath, [bin, "still", "watched.ts", "--frame", "10", "-o", "w.png", "--watch", "--json"], { cwd: dir });
    const lines: string[] = [];
    let wake = () => {};
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d: string) => {
      lines.push(...d.split("\n").filter(Boolean));
      wake();
    });
    const until = async (n: number) => {
      const t0 = Date.now();
      while (lines.length < n && Date.now() - t0 < 20_000) {
        await new Promise<void>((r) => {
          wake = r;
          setTimeout(r, 500);
        });
      }
    };
    try {
      await until(1);
      const first = readFileSync(join(dir, "w.png"));
      // The watcher may still be starting (Linux sets one up per folder): edit until it reacts.
      const source = readFileSync(join(dir, "watched.ts"), "utf8");
      for (let i = 0; i < 10 && lines.length < 2; i++) {
        writeFileSync(join(dir, "watched.ts"), source.replace("#101820", `#80201${i}`));
        await Promise.race([until(2), new Promise((r) => setTimeout(r, 2000))]);
      }
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(JSON.parse(lines[1]!).ok).toBe(true);
      expect(readFileSync(join(dir, "w.png")).equals(first)).toBe(false);
    } finally {
      child.kill();
    }
  }, 60_000);
});
