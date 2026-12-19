// The studio as a person uses it, in a real browser with real mouse and keyboard events: open an
// example, edit it on the preview and in the inspector, see the source file change, undo, write code,
// and export. It needs the built app (`pnpm build:studio`) and a Chrome, and is skipped without one.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome, launchChrome, type CdpBrowser, type CdpPage } from "../src/node/cdp.ts";
import { startPreview, studioAppDir, type Preview } from "../src/node/preview.ts";
import { FAKE_PROJECT, installFakeGitHub } from "./fixtures/github-fake.ts";

const example = fileURLToPath(new URL("../../../examples/title-intro/scene.ts", import.meta.url));
const chartsExample = fileURLToPath(new URL("../../../examples/charts/scene.ts", import.meta.url));
const chartsDataExample = fileURLToPath(new URL("../../../examples/charts/data.json", import.meta.url));
const ready = (() => {
  try {
    findChrome();
    return studioAppDir() !== null;
  } catch {
    return false;
  }
})();

const KEYS: Record<string, number> = { Enter: 13, Escape: 27, Backspace: 8, End: 35 };
const CONTROL = 2;

/** The RGB of a screenshot's pixels (8-bit RGB or RGBA PNG, not interlaced, as Chrome writes it). */
function pngPixels(png: Buffer): { width: number; channels: number; data: Uint8Array } {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = png[25] === 6 ? 4 : 3;
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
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
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      data[y * stride + x] = (row[x]! + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!) & 255;
    }
  }
  return { width, channels, data };
}

// A machine with no GPU draws in software, where one screenshot of the app can take a second.
describe.skipIf(!ready)("the studio app", { timeout: 90_000 }, () => {
  let dir: string;
  let file: string;
  let chartsDir: string;
  let chartsFile: string;
  let chartsData: string;
  let studio: Preview;
  let browser: CdpBrowser;
  let page: CdpPage;
  const errors: string[] = [];
  const source = () => readFileSync(file, "utf8");

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (what: string, is: () => boolean | Promise<boolean>, ms = 30_000) => {
    for (const start = Date.now(); Date.now() - start < ms; await wait(50)) if (await is()) return;
    const state = await page?.evaluate("JSON.stringify({ at: location.href, error: globalThis.__studio?.error(), loading: globalThis.__studio?.loading(), notice: globalThis.__studio?.notice(), question: globalThis.__studio?.question()?.kind })").catch(String);
    throw new Error(`timed out: ${what}; page: ${state}; errors: ${errors.join("; ")}`);
  };
  const inPage = (what: string, expression: string, ms?: number) => until(what, () => page.evaluate<boolean>(`!!(${expression})`).catch(() => false), ms);
  const mouse = (type: string, x: number, y: number, buttons = 0) => page.call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
  const click = async (label: string) => {
    await inPage(`"${label}" on the screen`, `__studioPlace(${JSON.stringify(label)})`);
    // A dialog or a panel may still be on its way to its place: wait until two reads agree.
    const place = () => page.evaluate<{ x: number; y: number; width: number; height: number } | null>(`__studioPlace(${JSON.stringify(label)})`);
    await wait(350);
    let r = await place();
    for (let i = 0; i < 40; i++) {
      await wait(100);
      const again = await place();
      if (again && r && JSON.stringify(again) === JSON.stringify(r)) break;
      r = again;
    }
    if (!r) throw new Error(`"${label}" left the screen`);
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    await mouse("mouseMoved", x, y);
    await mouse("mousePressed", x, y, 1);
    await mouse("mouseReleased", x, y);
  };
  const key = async (name: string, modifiers = 0) => {
    const code = KEYS[name] ?? name.toUpperCase().charCodeAt(0);
    const text = modifiers ? undefined : name === "Enter" ? "\r" : name.length === 1 ? name : undefined;
    await page.call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: name, windowsVirtualKeyCode: code, modifiers, text });
    await page.call("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: code, modifiers });
  };

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reel-test-studio-app-")));
    file = join(dir, "scene.ts");
    copyFileSync(example, file);
    chartsDir = join(dir, "charts");
    mkdirSync(chartsDir, { recursive: true });
    chartsFile = join(chartsDir, "scene.ts");
    chartsData = join(chartsDir, "data.json");
    copyFileSync(chartsExample, chartsFile);
    copyFileSync(chartsDataExample, chartsData);
    studio = await startPreview({ paths: [file, chartsFile], port: 0, cacheDir: join(dir, ".reel/cache"), check: false, page: "studio" });
    browser = await launchChrome(findChrome());
    page = await browser.newPage();
    page.onLog((type, text) => type === "error" && errors.push(text));
    await page.setViewport(1440, 900);
    await page.navigate(studio.url);
    await inPage("the scene", "globalThis.__studio?.index()", 30_000);
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves the app, dismisses the splash screen, and serves the old page at /preview", async () => {
    expect(studio.page).toBe("studio");
    const html = await (await fetch(new URL("/", studio.url))).text();
    expect(html).toContain("<title>Reel Studio</title>");
    expect(html).toContain('id="splash"');
    expect(html).toContain("Đang tải…");
    expect(html).not.toContain("\\0110ang");
    await inPage("splash dismissed", "!document.getElementById('splash')");
    expect((await fetch(new URL("/preview", studio.url))).status).toBe(200);
  });

  it("the mouse over a button changes its background only: no ring or border shows around it", async () => {
    await inPage("the Gallery button", `__studioPlace("Gallery", true)`);
    const r = (await page.evaluate<{ x: number; y: number; width: number; height: number }>(`__studioPlace("Gallery", true)`))!;
    const [x0, y0, x1, y1] = [Math.floor(r.x), Math.floor(r.y), Math.ceil(r.x + r.width), Math.ceil(r.y + r.height)];
    const shot = async () => pngPixels(Buffer.from(await page.screenshot(1440, 900)));
    const differ = (a: Awaited<ReturnType<typeof shot>>, b: typeof a, x: number, y: number) => {
      const i = (y * a.width + x) * a.channels;
      return Math.abs(a.data[i]! - b.data[i]!) + Math.abs(a.data[i + 1]! - b.data[i + 1]!) + Math.abs(a.data[i + 2]! - b.data[i + 2]!) > 6;
    };
    await mouse("mouseMoved", 4, 450);
    await wait(400);
    const rest = await shot();
    await mouse("mouseMoved", r.x + r.width / 2, r.y + r.height / 2);
    // Software drawing can take a while to show the hover: look again until the middle changes.
    let hover = await shot();
    for (let i = 0; i < 20 && !differ(rest, hover, x0 + 2, y0 + 2); i++) hover = await shot();
    // Inside, the fill changed (a corner of the box, away from the text).
    expect(differ(rest, hover, x0 + 2, y0 + 2)).toBe(true);
    // Outside, in a band 1 to 6 pixels around the box where a ring would be drawn, nothing changed.
    let outside = 0;
    for (let y = y0 - 6; y < y1 + 6; y++) for (let x = x0 - 6; x < x1 + 6; x++) if ((x < x0 || x >= x1 || y < y0 || y >= y1) && differ(rest, hover, x, y)) outside++;
    expect(outside).toBe(0);
    await mouse("mouseMoved", 4, 450);
  });

  it("the wheel zooms the preview and the timeline, and scrolls the code", async () => {
    const wheel = async (label: string, deltaY: number, modifiers = 0) => {
      const r = await page.evaluate<{ x: number; y: number; width: number; height: number }>(`__studioPlace(${JSON.stringify(label)})`);
      const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      await mouse("mouseMoved", at.x, at.y);
      await wait(300);
      const before = Buffer.from(await page.screenshot(1440, 900));
      await page.call("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY, modifiers });
      // Software drawing can take a while to show the next picture, so look again for a few seconds.
      let same = true;
      for (let i = 0; i < 10 && same; i++) {
        await wait(300);
        same = before.equals(Buffer.from(await page.screenshot(1440, 900)));
      }
      expect(same, `the wheel over "${label}" changes nothing`).toBe(false);
    };
    await wheel("Preview: click", -60, CONTROL);
    await wheel("Preview: click", 600, CONTROL);
    await wheel("Timeline", -60, CONTROL);
    await wheel("Code of scene.ts", 200);
    expect(errors).toEqual([]);
    // Back to the fitted picture, which the next test measures on.
    await page.navigate(studio.url);
    await inPage("the scene again", "globalThis.__studio?.index()");
  });

  it("a layer dragged on the preview is written to the source once, and undo takes it back", async () => {
    const before = source();
    await page.evaluate("__studio.seek(90)");
    await inPage("the title in view", '__studio.index().all.find((i) => i.node.label === "title").node.screenRect.x > 150');
    const at = await page.evaluate<{ x: number; y: number; w: number; h: number }>('__studio.index().all.find((i) => i.node.label === "title").node.screenRect');
    const pane = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("Preview: click")');
    // The picture is fitted in the pane with 16 px around it.
    const k = Math.min((pane.width - 32) / 1920, (pane.height - 32) / 1080);
    const x = pane.x + pane.width / 2 + (at.x + at.w / 2 - 960) * k;
    const y = pane.y + pane.height / 2 + (at.y + at.h / 2 - 540) * k;
    await mouse("mouseMoved", x, y);
    await mouse("mousePressed", x, y, 1);
    for (let i = 1; i <= 10; i++) await mouse("mouseMoved", x, y + 4 * i, 1);
    expect(source()).toBe(before);
    await mouse("mouseReleased", x, y + 40);
    await until("the source to change", () => source() !== before);
    const changed = source().split("\n").filter((line, i) => line !== before.split("\n")[i]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/y: \d+,/);
    expect(Math.abs(Number(/y: (\d+)/.exec(changed[0]!)![1]) - 430 - 40 / k)).toBeLessThan(3);
    await inPage("the step", "__studio.history().past.length === 1 && !__studio.busy()");
    await click("Undo");
    await until("the source to go back", () => source() === before);
  });

  it("a prop typed in the inspector is written to the source", async () => {
    await page.evaluate('__studio.select(__studio.index().all.find((i) => i.node.label === "title").key)');
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await click("Name");
    for (let i = 0; i < 5; i++) await key("Backspace");
    for (const ch of "big") await key(ch);
    await key("Enter");
    await until("the name in the source", () => source().includes('name: "big"'));
  });

  it("code typed in the pane is saved with the keyboard; a change from outside is read again", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await click("Code of scene.ts");
    await inPage("the caret", "document.activeElement?.tagName === 'TEXTAREA'");
    await key("End");
    for (const ch of "//e2e") await key(ch);
    await inPage("the text", "__studio.code().text.includes('//e2e')");
    expect(source()).not.toContain("//e2e");
    await key("s", CONTROL);
    await until("the save", () => source().includes("//e2e"));
    await inPage("no write going on", "!__studio.busy()");
    writeFileSync(file, source().replace("//e2e", "//outside"));
    await inPage("the outside change", "__studio.code().text.includes('//outside')");
  });

  it("the caret moving in the code selects the layer of its line, and the code keeps the focus", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await page.evaluate("__studio.select(null)");
    await click("Code of scene.ts");
    await inPage("the caret", "document.activeElement?.tagName === 'TEXTAREA'");
    const text = await page.evaluate<string>("__studio.code().text");
    const title = await page.evaluate<string>('__studio.index().all.find((i) => i.node.label === "big" || i.node.label === "title").key');
    // Up, line by line, until the caret is in the title's call.
    for (let i = 0; i < 120 && (await page.evaluate<string | null>("__studio.selected()")) !== title; i++) await key("ArrowUp");
    expect(await page.evaluate<string | null>("__studio.selected()")).toBe(title);
    expect(await page.evaluate<boolean>("document.activeElement?.tagName === 'TEXTAREA'")).toBe(true);
    // Down past the title's call: the next layer's line selects it.
    for (let i = 0; i < 60 && (await page.evaluate<string | null>("__studio.selected()")) === title; i++) await key("ArrowDown");
    const next = await page.evaluate<string | null>("__studio.selected()");
    expect(next).not.toBe(title);
    expect(next).not.toBeNull();
    expect(await page.evaluate<boolean>("document.activeElement?.tagName === 'TEXTAREA'")).toBe(true);
    expect(await page.evaluate<string>("__studio.code().text")).toBe(text);
    await key("Escape");
  });

  it("a layer's keyframes open on the timeline: a diamond dragged and an easing picked are written, and undo takes them back", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    const before = source();
    expect(before).toContain("title.alpha = interpolate(frame, [8, 22], [0, 1]);");
    const title = await page.evaluate<string>('__studio.index().all.find((i) => i.node.source?.variableName === "title").key');
    const name = await page.evaluate<string>(`__studio.index().byKey.get(${JSON.stringify(title)}).node.label`);
    await click(`Show keyframes of ${name}`);
    await inPage("the row open", `__studio.expanded().size > 0`);
    await inPage("the keyframe rows drawn", `!!__studioPlace("Hide keyframes of ${name}")`);
    await wait(400);
    const tl = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("Timeline")');
    const chevron = await page.evaluate<{ x: number; y: number; width: number; height: number }>(`__studioPlace("Hide keyframes of ${name}")`);
    const labels = Math.min(180, Math.round(tl.width * 0.25));
    const duration = await page.evaluate<number>("__studio.config().durationInFrames");
    const zoom = Math.max(40, tl.width - labels - 16) / duration;
    // Under the title's row: its x (a spring), then its alpha.
    const x = tl.x + labels + 22 * zoom;
    const y = chevron.y + chevron.height / 2 + 2 * 26;
    await mouse("mouseMoved", x, y);
    await mouse("mousePressed", x, y, 1);
    await inPage("the keyframe picked", `__studio.keyframe()?.prop === "alpha" && __studio.keyframe()?.index === 1`);
    for (let i = 1; i <= 10; i++) await mouse("mouseMoved", x + i * zoom, y, 1);
    expect(source()).toBe(before);
    await mouse("mouseReleased", x + 10 * zoom, y);
    await until("the keyframe moved in the source", () => source().includes("title.alpha = interpolate(frame, [8, 32], [0, 1]);"));
    await inPage("no write going on", "!__studio.busy()");
    // The scene read again has it, and the keyframe is still picked: the inspector shows its easing.
    await inPage("the moved keyframe in the scene", `__studio.index().byKey.get(${JSON.stringify(title)}).node.source.keyframes.find((k) => k.prop === "alpha").keyframes[1].frame === 32 && __studio.keyframe()?.prop === "alpha"`);
    // The easing preset in the inspector.
    // The select, not the side tabs' "Presets".
    await click("Preset, pop-up");
    await click("Ease Out");
    await until("the easing in the source", () => source().includes("title.alpha = interpolate(frame, [8, 32], [0, 1], { easing: Easing.out(Easing.cubic) });"));
    await inPage("no write going on", "!__studio.busy()");
    const steps = await page.evaluate<number>("__studio.history().past.length");
    await page.evaluate("__studio.undo()");
    await page.evaluate("__studio.undo()");
    await until("the source back", () => source() === before);
    // The file is written before the app hears back, so wait for its history to follow.
    await inPage("two steps undone", `!__studio.busy() && __studio.history().past.length === ${steps - 2}`);
    // Leave the app as the next tests expect it: rows closed and no keyframe picked.
    await page.evaluate("__studio.selectKeyframe(null); for (const k of [...__studio.expanded()]) __studio.toggleExpanded(k, false)");
    await inPage("the rows closed", "__studio.expanded().size === 0 && !__studio.keyframe()");
    expect(errors).toEqual([]);
  });

  it("exports a still and a video from the dialog", async () => {
    await page.evaluate("__studio.select(null)");
    await key("e", CONTROL);
    await click("Still");
    await click("Frame");
    const start = async (ending: string): Promise<Buffer> => {
      const jobs = await page.evaluate<number>("__studio.jobs().length");
      await inPage("no export going on", "!__studio.jobs().some((j) => j.status === 'running')");
      await click("Export");
      await inPage(`an export to ${ending}`, `__studio.jobs().length > ${jobs}`);
      await inPage(`${ending} to be done`, "__studio.jobs().at(-1).status !== 'running'", 90_000);
      const job = await page.evaluate<{ status: string; output: string }>("__studio.jobs().at(-1)");
      expect(job).toMatchObject({ status: "done", output: expect.stringMatching(new RegExp(`^out/.+\\${ending}$`)) });
      return readFileSync(join(dir, job.output));
    };
    expect((await start(".png")).subarray(1, 4).toString()).toBe("PNG");
    await click("Video");
    expect((await start(".mp4")).subarray(4, 8).toString()).toBe("ftyp");
    // Close the export dialog before the next test.
    await key("Escape");
    await wait(200);
  }, 180_000);

  it("code pane shows IDE file tabs, switches between scene.ts and data.json, tracks dirty state, and avoids overflow in dark and light themes", async () => {
    await page.evaluate("__studio.open(__studio.compositions()[1].id)");
    await inPage("charts scene loaded", "__studio.code()?.path === 'scene.ts' && !!__studioPlace('data.json')");

    const verifyBounds = async () => {
      const box = await page.evaluate<{
        scene: { x: number; y: number; width: number; height: number };
        data: { x: number; y: number; width: number; height: number };
        save: { x: number; y: number; width: number; height: number };
        code: { x: number; y: number; width: number; height: number };
        overflow: boolean;
      }>(`({
        scene: __studioPlace("scene.ts"),
        data: __studioPlace("data.json"),
        save: __studioPlace("Save"),
        code: __studioPlace("Code of "),
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      })`);
      expect(box.overflow).toBe(false);
      expect(box.scene.x).toBeGreaterThanOrEqual(box.code.x);
      expect(box.data.x).toBeGreaterThanOrEqual(box.scene.x + box.scene.width - 1);
      expect(box.data.x + box.data.width).toBeLessThanOrEqual(box.save.x);
      expect(box.save.x + box.save.width).toBeLessThanOrEqual(box.code.x + box.code.width);
      return box;
    };

    // Dark theme: scene.ts active (32px connecting to editor), data.json inactive (31px above hairline).
    const darkInitial = await verifyBounds();
    expect(darkInitial.scene.height).toBe(32);
    expect(darkInitial.data.height).toBe(31);

    // Click data.json tab and verify switch.
    await click("data.json");
    await inPage("data.json active", "__studio.code()?.path === 'data.json' && !!__studioPlace('Code of data.json')");
    const darkSwitched = await verifyBounds();
    expect(darkSwitched.scene.height).toBe(31);
    expect(darkSwitched.data.height).toBe(32);

    // Make unsaved edit in data.json, verify dirty indicator stays on data.json tab even after switching back to scene.ts.
    const beforeData = readFileSync(chartsData, "utf8");
    await page.evaluate("__studio.typed(__studio.code().text.replace('Streaming in 2026', 'Streaming in 2027'))");
    await inPage("data.json dirty indicator", "!!__studioPlace('data.json (Unsaved)')");
    await click("scene.ts");
    await inPage("back to scene.ts with data.json still dirty", "__studio.code()?.path === 'scene.ts' && !!__studioPlace('data.json (Unsaved)')");

    // Switch to Light theme and verify layout & zero horizontal overflow.
    await click("Light theme");
    await wait(350);
    await inPage("light theme tabs", "!!__studioPlace('scene.ts') && !!__studioPlace('data.json (Unsaved)')");
    await verifyBounds();

    // Switch back to data.json, save via the pinned Save button, and verify dirty indicator clears and disk updates.
    await click("data.json");
    await inPage("data.json reopened", "__studio.code()?.path === 'data.json'");
    await click("Save");
    await until("data.json saved to disk", () => readFileSync(chartsData, "utf8").includes("Streaming in 2027"));
    await inPage("dirty indicator cleared", "!__studioPlace('data.json (Unsaved)') && !!__studioPlace('data.json')");
    expect(readFileSync(chartsData, "utf8")).not.toBe(beforeData);

    // Close data.json tab -> switches to adjacent scene.ts tab, then reopen data.json via CodePane's docked right-side file list.
    await click("Close data.json");
    await inPage("scene.ts active after closing data.json", "__studio.code()?.path === 'scene.ts' && !__studioPlace('Close data.json')");
    const headerBefore = await page.evaluate<{
      format: { x: number; y: number; width: number; height: number };
      save: { x: number; y: number; width: number; height: number };
      toggle: { x: number; y: number; width: number; height: number };
      code: { x: number; y: number; width: number; height: number };
    }>(`({
      format: __studioPlace("Format code"),
      save: __studioPlace("Save"),
      toggle: __studioPlace("Show file list"),
      code: __studioPlace("Code of scene.ts"),
    })`);
    // Format sits left of Save, and the file-list toggle button stays outside (far right).
    expect(headerBefore.format.x + headerBefore.format.width).toBeLessThanOrEqual(headerBefore.save.x);
    expect(headerBefore.save.x + headerBefore.save.width).toBeLessThanOrEqual(headerBefore.toggle.x);
    expect(headerBefore.toggle.x + headerBefore.toggle.width).toBeLessThanOrEqual(headerBefore.code.x + headerBefore.code.width);

    // Click Format code on charts/scene.ts -> expands long object literals into multi-line indented code, marks dirty, and Ctrl+Z undoes it.
    const unformattedScene = await page.evaluate<string>("__studio.code().text");
    await click("Format code");
    await inPage("charts scene.ts formatted and dirty", "__studio.code().text.includes('      name: \"heading\",\\n      x: 192,') && !!__studioPlace('scene.ts (Unsaved)')");
    await key("z", CONTROL);
    await inPage("format undone with Ctrl+Z", `__studio.code().text === ${JSON.stringify(unformattedScene)} && !__studioPlace('scene.ts (Unsaved)')`);

    // Hiding a single multi-node chart child (`regions bar Oceania`) hides only that child via per-node override,
    // without hiding siblings or writing `hidden` into `barChart(...)` in charts/scene.ts.
    const chartsSceneBeforeHide = readFileSync(chartsFile, "utf8");
    await page.evaluate("__studio.seek(120)");
    await inPage("charts grown in at frame 120", '__studio.index().all.find((i) => i.node.label === "regions bar Oceania")?.node.props.hidden === false');
    const oceaniaKey = await page.evaluate<string>(`__studio.index().all.find((i) => i.node.label === "regions bar Oceania").key`);
    await page.evaluate(`__studio.select(${JSON.stringify(oceaniaKey)})`);
    await inPage("Oceania layer expanded and visible", "!!__studioPlace('regions bar Oceania')");
    await wait(200);
    const oceaniaRowPlace = await page.evaluate<{ x: number; y: number; width: number; height: number }>(`__studioPlace("regions bar Oceania")`);
    // The trailing eye button sits immediately to the right of the row's main focusable.
    const [eyeX, eyeY] = [oceaniaRowPlace.x + oceaniaRowPlace.width + 14, oceaniaRowPlace.y + oceaniaRowPlace.height / 2];
    await mouse("mouseMoved", eyeX, eyeY);
    await mouse("mousePressed", eyeX, eyeY, 1);
    await mouse("mouseReleased", eyeX, eyeY);
    await inPage("only Oceania hidden override active", `__studio.hiddenOverrides().get(${JSON.stringify(oceaniaKey)}) === true && __studio.hiddenOverrides().size === 1`);
    expect(readFileSync(chartsFile, "utf8")).toBe(chartsSceneBeforeHide);
    // Toggle back to visible cleanly.
    await mouse("mousePressed", eyeX, eyeY, 1);
    await mouse("mouseReleased", eyeX, eyeY);
    await inPage("Oceania override cleared", "__studio.hiddenOverrides().size === 0");
    await page.evaluate("__studio.select(null)");

    await click("Show file list");
    await inPage("docked file list open with splitter and data.json", "!!__studioPlace('Hide file list') && !!__studioPlace('Resize file list') && !!__studioPlace('data.json')");
    const openLayout = await page.evaluate<{
      code: { x: number; y: number; width: number; height: number };
      splitter: { x: number; y: number; width: number; height: number };
      dataRow: { x: number; y: number; width: number; height: number };
      overflow: boolean;
    }>(`({
      code: __studioPlace("Code of scene.ts"),
      splitter: __studioPlace("Resize file list"),
      dataRow: __studioPlace("data.json"),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    })`);
    expect(openLayout.overflow).toBe(false);
    expect(openLayout.code.width).toBeLessThan(headerBefore.code.width);
    expect(openLayout.splitter.x).toBeGreaterThanOrEqual(openLayout.code.x + openLayout.code.width - 1);
    expect(openLayout.dataRow.x).toBeGreaterThanOrEqual(openLayout.splitter.x + openLayout.splitter.width - 1);

    // Drag the SplitPane divider left to narrow the code editor and widen the docked file list.
    const [sx, sy] = [openLayout.splitter.x + openLayout.splitter.width / 2, openLayout.splitter.y + openLayout.splitter.height / 2];
    await mouse("mouseMoved", sx, sy);
    await mouse("mousePressed", sx, sy, 1);
    for (let i = 1; i <= 5; i++) await mouse("mouseMoved", sx - i * 8, sy, 1);
    await mouse("mouseReleased", sx - 40, sy);
    await wait(150);
    const draggedCode = await page.evaluate<{ width: number }>(`__studioPlace("Code of scene.ts")`);
    expect(draggedCode.width).toBeLessThan(openLayout.code.width);

    // Click closed data.json in the docked file list -> reopens tab and activates it.
    await click("data.json");
    await inPage("data.json reopened from docked file list", "__studio.code()?.path === 'data.json' && !!__studioPlace('Close data.json')");

    // Toggle the docked file list closed -> code editor restores full width.
    await click("Hide file list");
    await inPage("docked file list closed", "!!__studioPlace('Show file list') && !__studioPlace('Resize file list')");
    const restoredCode = await page.evaluate<{ width: number }>(`__studioPlace("Code of data.json")`);
    expect(restoredCode.width).toBe(headerBefore.code.width);

    // Close both tabs -> shows empty state, then reopen data.json from the left Files tree panel.
    await click("Close data.json");
    await inPage("scene.ts active again", "__studio.code()?.path === 'scene.ts' && !__studioPlace('Close data.json')");
    await click("Close scene.ts");
    await inPage("all tabs closed", "__studio.openTabs().length === 0 && __studio.code() === null");

    // Open the Files tree panel in the left sidebar and reopen data.json from it.
    await click("Files");
    await inPage("data.json visible in Files tree", "!!__studioPlace('data.json')");
    await click("data.json");
    await inPage("data.json reopened from Files tree", "__studio.code()?.path === 'data.json' && !!__studioPlace('Close data.json')");

    // Restore Dark theme, Layers tab, and original composition.
    await click("Layers");
    await click("Dark theme");
    await wait(250);
    await page.evaluate('__studio.open("0")');
    await inPage("original scene back", '__studio.currentId() === "0" && __studio.index()');
  });

  it("creates a new project from the dialog and opens it in Studio", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await click("New project");
    await inPage("the new project dialog", '__studioPlace("Project name")');
    await click("Project name");
    for (const ch of "fresh-intro") await key(ch);
    await click("Create project");
    await until("new scene.ts written on disk", () => existsSync(join(dir, "fresh-intro/scene.ts")));
    await inPage("the new project opened and rendered", '__studio.current()?.name.endsWith("fresh-intro/scene.ts") && __studio.index()?.all.some((i) => i.node.label === "title")');
    expect(readFileSync(join(dir, "fresh-intro/scene.ts"), "utf8")).toContain("Fresh Intro");
    await inPage("the dialog closed", '!__studioPlace("Create project")');
  });

  it("imports pasted AI-generated code via the dialog and handles invalid code without crashing", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await click("New project");
    await inPage("import tab", '__studioPlace("Paste / Import code")');
    await click("Paste / Import code");
    await click("Project name");
    for (const ch of "ai-demo") await key(ch);
    await click("Composition code");
    await inPage("code textarea focused", "document.activeElement?.tagName === 'TEXTAREA'");
    // First test invalid code: dialog rejects it cleanly and leaves no folder on disk.
    await page.call("Input.insertText", { text: "export const nope = 1;" });
    await click("Import & open");
    await wait(500);
    expect(existsSync(join(dir, "ai-demo"))).toBe(false);
    expect(errors).toEqual([]);
    // Now replace with valid AI-generated composition code and import it.
    await click("Composition code");
    await key("a", CONTROL);
    await key("Backspace");
    const aiCode = `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 60,
  background: "#101014",
  setup(stage) {
    stage.node({ name: "hero", x: 120, y: 300, w: 1040, text: "Imported AI Scene", fontSize: 64, lineHeight: 76, fontFamily: "sans-serif", color: "#ffffff" });
    return () => {};
  },
});`;
    await page.call("Input.insertText", { text: aiCode });
    await click("Import & open");
    await until("ai-demo scene.ts written", () => existsSync(join(dir, "ai-demo/scene.ts")));
    await inPage("imported scene rendered", '__studio.current()?.name.endsWith("ai-demo/scene.ts") && __studio.index()?.all.some((i) => i.node.label === "hero")');
    expect(readFileSync(join(dir, "ai-demo/scene.ts"), "utf8")).toContain("Imported AI Scene");
    // Switch back to the original composition for cleanliness, at once: a composition opened
    // before the new one has drawn must not leave the dialog waiting for it.
    await page.evaluate('__studio.open("0")');
    await inPage("original scene back", '__studio.currentId() === "0" && __studio.index()');
    await inPage("the dialog closed", '!__studioPlace("Import & open")');
  });

  it("edits an input prop live and saves it, inserts a preset and undoes it, and copies the Ask AI prompt", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    // Inputs: typing in a field sets the player up again with the value; Save writes the default.
    await click("Inputs");
    await click("Title");
    await key("End");
    for (const ch of " now") await key(ch);
    await inPage("the player set up with the value", `document.querySelector('iframe[title="player"]')?.src.includes("props=") && __studio.config()?.inputs?.title === "Video as code now"`);
    expect(source()).toContain('title: "Video as code",');
    await click("Save as defaults");
    await until("the default in the source", () => source().includes('title: "Video as code now",'));
    await inPage("nothing left to save", "!Object.keys(__studio.inputs()).length && !__studio.busy()");
    await page.evaluate("__studio.undo()");
    await until("undo takes the default back", () => source().includes('title: "Video as code",'));

    // Presets: a press writes the block into setup and selects its layer; undo takes it out.
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await page.evaluate("__studio.seek(30)");
    await click("Presets");
    await click("Insert Lower third");
    await until("the preset in the source", () => source().includes("stage.sequence({ from: 30, durationInFrames: 120 }"));
    await inPage("its layer selected", '__studio.index().byKey.get(__studio.selected())?.node.label === "Lower third"');
    expect(source()).toContain("bar.w = interpolate(local,");
    await page.evaluate("__studio.undo()");
    await until("undo takes the preset out", () => !source().includes("Lower third"));

    // Ask AI: Copy prompt puts the standard prompt, the scene and the request on the clipboard.
    await click("Ask AI");
    await page.evaluate("globalThis.__copied = []; navigator.clipboard.writeText = async (t) => void globalThis.__copied.push(t); true");
    await click("What should the video do?");
    for (const ch of "Make it blue") await key(ch);
    await click("Copy prompt");
    await inPage("the prompt copied", "globalThis.__copied.length === 1");
    const prompt = await page.evaluate<string>("globalThis.__copied[0]");
    expect(prompt).toMatch(/^You write videos as code with reel/);
    expect(prompt).toContain("## The current scene (scene.ts): 1920x1080, 30 fps, 180 frames");
    expect(prompt).toContain('"kicker": "EPISODE 1"');
    expect(prompt.endsWith("## The request\n\nMake it blue")).toBe(true);

    // The chat's answer, with its code in a fence among text, comes back as a new project.
    await click("Paste the answer");
    await click("Project name");
    for (const ch of "ai-answer") await key(ch);
    await click("Composition code");
    const answer = "Here it is:\n\n```ts\n" + `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 1280, height: 720, fps: 30, durationInFrames: 60, background: "#101014",
  props: { headline: "From the chat" },
  setup(stage, props) {
    stage.node({ name: "headline", x: 120, y: 300, w: 1040, text: props.headline, fontSize: 64, lineHeight: 76, color: "#ffffff" });
  },
});` + "\n```\n\nIt shows a headline.";
    await page.call("Input.insertText", { text: answer });
    await click("Import & open");
    await until("ai-answer scene.ts written", () => existsSync(join(dir, "ai-answer/scene.ts")));
    expect(readFileSync(join(dir, "ai-answer/scene.ts"), "utf8")).not.toContain("Here it is");
    await inPage("the answer rendered", '__studio.current()?.name.endsWith("ai-answer/scene.ts") && __studio.config()?.props?.headline === "From the chat"');
    await page.evaluate('__studio.open("0")');
    await inPage("original scene back", '__studio.currentId() === "0" && __studio.index()');
    await click("Inspector");
    expect(errors).toEqual([]);
  });

  it("imports a project from a GitHub address into a folder: code, data and public files", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    await page.evaluate(installFakeGitHub({ "ada/films": FAKE_PROJECT }));
    await page.evaluate('__studio.importFromGitHub("https://github.com/ada/films/blob/main/videos/neon/scene.ts")');
    await until("the pulled folder on disk", () => existsSync(join(dir, "neon/scene.ts")) && existsSync(join(dir, "neon/public/dot.png")));
    expect(JSON.parse(readFileSync(join(dir, "neon/data.json"), "utf8"))).toEqual({ title: "Pulled from GitHub" });
    expect(existsSync(join(dir, "neon/node_modules"))).toBe(false);
    await inPage("the pulled project rendered", '__studio.current()?.name.endsWith("neon/scene.ts") && __studio.index()?.all.some((i) => i.node.label === "headline") && !__studio.error()');
    await page.evaluate('__studio.open("0")');
    await inPage("original scene back", '__studio.currentId() === "0" && __studio.index()');
  });

  it("dialogs show centered titles with a drag-to-close pill that closes when dragged down", async () => {
    const dialogOpenExpr = '(() => { const r = __studioPlace("Close"); return !!r && r.x < 1000; })()';
    // A toast left from the last test has a "Close" button too; on a slow runner it is still up and
    // would be found in place of the dialog's. Close any first.
    for (let i = 0; i < 5 && (await page.evaluate<boolean>('!!__studioPlace("Close")')); i++) {
      await click("Close");
      await wait(400);
    }
    await click("Keyboard shortcuts");
    await inPage("shortcuts dialog open", dialogOpenExpr);
    await wait(450);
    const closeBtn = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("Close")');
    // The slim 24px drag pill sits directly above the header, centered in the 1440px viewport.
    const [pillX, pillY] = [720, closeBtn.y - 12];
    // Short drag (60px) springs back and keeps the dialog open.
    await mouse("mouseMoved", pillX, pillY);
    await mouse("mousePressed", pillX, pillY, 1);
    for (let i = 1; i <= 6; i++) {
      await mouse("mouseMoved", pillX, pillY + i * 10, 1);
      await wait(16);
    }
    await mouse("mouseReleased", pillX, pillY + 60);
    await wait(500);
    expect(await page.evaluate<boolean>(dialogOpenExpr)).toBe(true);
    // Dragging past the threshold (280px) plays the slide-down exit animation before unmounting.
    // The drag goes well past it (360px): a slow runner coalesces moves, and a release right at
    // the threshold can spring back.
    await mouse("mouseMoved", pillX, pillY);
    await mouse("mousePressed", pillX, pillY, 1);
    for (let i = 1; i <= 18; i++) {
      await mouse("mouseMoved", pillX, pillY + i * 20, 1);
      await wait(16);
    }
    await wait(100);
    const beforeRelease = await page.evaluate<{ y: number }>('__studioPlace("Close")');
    await mouse("mouseReleased", pillX, pillY + 360);
    // Mid-flight (60ms into the 220ms fall) the dialog is still mounted and lower than where it was
    // let go. A slow runner can read it after the fall has ended: then only the dialog's own button
    // counts (a toast's "Close" on the right is not it), and the fall is not checked.
    await wait(60);
    const midFall = await page.evaluate<{ x: number; y: number } | null>('(() => { const r = __studioPlace("Close"); return r && r.x < 1000 ? r : null; })()');
    if (midFall) expect(midFall.y).toBeGreaterThan(beforeRelease.y);
    await inPage("shortcuts dialog closed by drag", `!(${dialogOpenExpr})`);
  });

  it("supports Stage safe area, multi-select + quick align, track lock/mute, markers, clip split, and audio mute in real browser", async () => {
    // Create a clean multi-layer + sequence composition via the New project dialog's Import code tab
    // so we test Smart Guides/Align, Multi-Select, Track Lock/Mute, Markers, Split, and Audio toggle cleanly.
    const stageScene = `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 120,
  background: "#101014",
  setup(stage) {
    stage.node({ name: "boxA", x: 100, y: 120, w: 200, h: 100, color: "#5fa1f3" });
    stage.node({ name: "boxB", x: 500, y: 320, w: 160, h: 100, color: "#4ade80" });
    stage.sequence({ from: 20, durationInFrames: 80 }, (s) => {
      s.node({ name: "actCard", x: 200, y: 200, w: 120, h: 60, color: "#fbbf24" });
    });
    return () => {};
  },
});`;
    const created = await page.evaluate<{ ok: boolean; composition: { id: string } }>(
      `fetch("/api/compositions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "phase1-e2e", template: "code", code: ${JSON.stringify(stageScene)} }) }).then((r) => r.json())`,
    );
    expect(created.ok).toBe(true);
    const phase1File = join(dir, "phase1-e2e/scene.ts");
    await page.evaluate(`__studio.open(${JSON.stringify(created.composition.id)})`);
    await inPage("phase1 scene loaded", '__studio.index()?.all.some((i) => i.node.label === "boxA")');

    // 1. Safe Area overlay toggle via TransportBar button & G shortcut.
    expect(await page.evaluate<boolean>("__studio.safeArea()")).toBe(false);
    await click("Safe area guides: off");
    await inPage("safe area enabled", "__studio.safeArea() === true");
    await click("Safe area guides: on");
    await inPage("safe area disabled", "__studio.safeArea() === false");

    // 2. Quick Align single layer (boxA centered horizontally on 1280px stage -> x: 540).
    await click("boxA");
    await inPage("boxA selected", '__studio.selected() === "0"');
    await click("Align horizontal center");
    await until("boxA centered in source", () => readFileSync(phase1File, "utf8").includes("x: 540"));
    await inPage("align settled", "!__studio.busy() && !__studio.loading()");
    await click("Undo");
    await until("boxA restored in source", () => readFileSync(phase1File, "utf8").includes("x: 100"));
    await inPage("undo settled", "!__studio.busy() && !__studio.loading()");

    // 3. Multi-select (Shift+Click on Layers) + Quick Align left aligns boxB to boxA's x: 100 in one step.
    await click("boxA");
    await inPage("boxA selected again", '__studio.selection().join(",") === "0"');
    const boxBPlace = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("boxB")');
    await page.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: boxBPlace.x + 20, y: boxBPlace.y + boxBPlace.height / 2, button: "none", buttons: 0, modifiers: 8 });
    await page.call("Input.dispatchMouseEvent", { type: "mousePressed", x: boxBPlace.x + 20, y: boxBPlace.y + boxBPlace.height / 2, button: "left", buttons: 1, clickCount: 1, modifiers: 8 });
    await page.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: boxBPlace.x + 20, y: boxBPlace.y + boxBPlace.height / 2, button: "left", buttons: 0, clickCount: 1, modifiers: 8 });
    await inPage("both boxes multi-selected", '__studio.selection().length === 2');
    await click("Align left");
    await until("boxB aligned to x: 100", () => readFileSync(phase1File, "utf8").includes('name: "boxB", x: 100'));
    await inPage("multi-align settled", "!__studio.busy() && !__studio.loading()");

    // 4. Track Lock & Mute on Timeline.
    await click("Lock track: boxA");
    await inPage("boxA track locked", '__studio.isItemLocked("0") === true');
    await click("Unlock track: boxA");
    await inPage("boxA track unlocked", '__studio.isItemLocked("0") === false');

    const beforeMute = readFileSync(phase1File, "utf8");
    await click("Mute track: boxA");
    await inPage("boxA track muted", '__studio.mutedTracks().has("l:0") === true');
    expect(readFileSync(phase1File, "utf8")).toBe(beforeMute);
    await click("Unmute track: boxA");
    await inPage("boxA track unmuted", '__studio.mutedTracks().has("l:0") === false');

    // 5. Timeline Markers: add via TransportBar button, verify marker exists, toggle off.
    await page.evaluate("__studio.seek(45)");
    await click("Add or remove marker");
    await inPage("marker added at frame 45", "__studio.markers().length === 1 && __studio.markers()[0].frame === 45");
    await click("Add or remove marker");
    await inPage("marker removed", "__studio.markers().length === 0");

    // 6. Split Clip: select sequence at frame 50 (inside [20..100]), click Split button, verify two sequences on disk, Undo restores.
    const seqKey = await page.evaluate<string>('__studio.index().all.find((i) => i.kind === "sequence").key');
    await page.evaluate(`__studio.select(${JSON.stringify(seqKey)}); __studio.seek(50);`);
    await inPage("split enabled", "__studio.canSplit() === true");
    await click("Split clip at playhead");
    await until("sequence split in source", () => {
      const text = readFileSync(phase1File, "utf8");
      return text.includes("from: 20, durationInFrames: 30") && text.includes("from: 50, durationInFrames: 50");
    });
    await inPage("split settled", "!__studio.busy() && !__studio.loading()");
    await click("Undo");
    await until("split undone", () => readFileSync(phase1File, "utf8").includes("from: 20, durationInFrames: 80"));

    // 7. Audio master mute toggle & playback resilience in headless Chrome.
    await click("Mute preview audio");
    await inPage("audio muted", "__studio.muted() === true");
    await click("Unmute preview audio");
    await inPage("audio unmuted", "__studio.muted() === false");
    await page.evaluate("__studio.play()");
    await wait(120);
    await page.evaluate("__studio.pause()");
    expect(errors).toEqual([]);
  });

  it("shows asset and timeline thumbnails, keeps stage coordinates at preview quality 1/2 and 1/4, and exports GIF, WebM and PNG frames", async () => {
    await inPage("no write going on", "!__studio.busy() && !__studio.loading()");
    const scene = (withImage: boolean) => `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 30,
  background: "#101014",
  setup(stage) {
    ${withImage ? 'stage.node({ name: "poster", x: 0, y: 0, w: 640, h: 360, src: "/thumb.png" });' : ""}
    stage.node({ name: "box", x: 700, y: 400, w: 200, h: 100, color: "#5fa1f3" });
    return () => {};
  },
});
`;
    const created = await page.evaluate<{ ok: boolean; composition: { id: string } }>(
      `fetch("/api/compositions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "phase2-e2e", template: "code", code: ${JSON.stringify(scene(false))} }) }).then((r) => r.json())`,
    );
    expect(created.ok).toBe(true);
    const id = created.composition.id;
    const sceneFile = join(dir, "phase2-e2e/scene.ts");
    await page.evaluate(`__studio.open(${JSON.stringify(id)})`);
    await inPage("phase2 scene loaded", '__studio.index()?.all.some((i) => i.node.label === "box")');
    // A solid red picture, uploaded as the composition's asset, then shown by a layer.
    const uploaded = await page.evaluate<boolean>(`(async () => {
      const c = document.createElement("canvas"); c.width = 64; c.height = 64;
      const g = c.getContext("2d"); g.fillStyle = "#ff0000"; g.fillRect(0, 0, 64, 64);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      const res = await fetch("/api/assets?id=${id}&name=thumb.png", { method: "POST", headers: { "content-type": "image/png" }, body: blob });
      return res.ok;
    })()`);
    expect(uploaded).toBe(true);
    writeFileSync(sceneFile, scene(true));
    await inPage("the image layer", '__studio.index()?.all.some((i) => i.node.label === "poster") && !__studio.loading()');
    await click("Assets");
    await inPage("the asset listed", '__studio.assets().some((a) => a.name === "thumb.png") && !!__studioPlace("thumb.png")');
    await wait(600);
    // The color under a point of the window, from a screenshot decoded in the page.
    const colorAt = async (x: number, y: number) => {
      const { data } = await page.call<{ data: string }>("Page.captureScreenshot", { format: "png" });
      return page.evaluate<number[]>(`(async () => {
        const blob = await (await fetch("data:image/png;base64,${data}")).blob();
        const bitmap = await createImageBitmap(blob);
        const c = new OffscreenCanvas(bitmap.width, bitmap.height);
        const g = c.getContext("2d"); g.drawImage(bitmap, 0, 0);
        const k = bitmap.width / innerWidth;
        return [...g.getImageData(Math.round(${x} * k), Math.round(${y} * k), 1, 1).data];
      })()`);
    };
    const red = (rgba: number[]) => rgba[0]! > 200 && rgba[1]! < 60 && rgba[2]! < 60;
    const row = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("thumb.png")');
    await until("the asset thumbnail drawn", async () => red(await colorAt(row.x + 6 + 15, row.y + row.height / 2)));
    // The poster's clip starts with its picture, just right of its track's header (its Mute button ends 2 px before).
    const header = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("Mute track: poster")');
    await until("the clip thumbnail drawn", async () => red(await colorAt(header.x + header.width + 15, header.y + header.height / 2)));
    await click("Layers");

    // Preview quality: the player opens again at the scale; scene coordinates stay the video's.
    const rectOf = () => page.evaluate<{ x: number; y: number; w: number; h: number }>('__studio.index().all.find((i) => i.node.label === "box").node.screenRect');
    const full = await rectOf();
    for (const q of [0.5, 0.25]) {
      await page.evaluate(`__studio.setPreviewQuality(${q})`);
      await inPage(`the player at ${q}`, `document.querySelector('iframe[title="player"]')?.src.includes("scale=${q}") && !__studio.loading() && __studio.index()`);
      expect(await rectOf()).toEqual(full);
    }
    // A drag at a quarter of the pixels moves the layer by the same composition pixels.
    const before = readFileSync(sceneFile, "utf8");
    const pane = await page.evaluate<{ x: number; y: number; width: number; height: number }>('__studioPlace("Preview: click")');
    const k = Math.min((pane.width - 32) / 1280, (pane.height - 32) / 720);
    const x = pane.x + pane.width / 2 + (full.x + full.w / 2 - 640) * k;
    const y = pane.y + pane.height / 2 + (full.y + full.h / 2 - 360) * k;
    await mouse("mouseMoved", x, y);
    await mouse("mousePressed", x, y, 1);
    for (let i = 1; i <= 10; i++) await mouse("mouseMoved", x, y + 4 * i, 1);
    await mouse("mouseReleased", x, y + 40);
    await until("the drag written", () => readFileSync(sceneFile, "utf8") !== before);
    const moved = /name: "box", x: \d+, y: (\d+)/.exec(readFileSync(sceneFile, "utf8"));
    expect(Math.abs(Number(moved![1]) - 400 - 40 / k)).toBeLessThan(3);
    await inPage("the drag settled", "!__studio.busy() && !__studio.loading()");
    await page.evaluate("__studio.setPreviewQuality(1)");
    await inPage("full quality again", `!document.querySelector('iframe[title="player"]')?.src.includes("scale=") && !__studio.loading()`);

    // Export GIF, WebM and PNG frames from the dialog.
    await page.evaluate("__studio.select(null)");
    await key("e", CONTROL);
    const run = async (tab: string, output: RegExp) => {
      await click(tab);
      const jobs = await page.evaluate<number>("__studio.jobs().length");
      await inPage("no export going on", "!__studio.jobs().some((j) => j.status === 'running')");
      await click("Export");
      await inPage(`an export of ${tab}`, `__studio.jobs().length > ${jobs}`);
      await inPage(`${tab} to be done`, "__studio.jobs().at(-1).status !== 'running'", 90_000);
      const job = await page.evaluate<{ status: string; output: string; error?: unknown }>("__studio.jobs().at(-1)");
      expect(job, JSON.stringify(job)).toMatchObject({ status: "done", output: expect.stringMatching(output) });
      // Outputs are relative to the composition's folder.
      return join(dir, "phase2-e2e", job.output);
    };
    expect(readFileSync(await run("GIF", /\.gif$/)).subarray(0, 6).toString()).toBe("GIF89a");
    expect(readFileSync(await run("WebM", /\.webm$/)).subarray(0, 4).toString("hex")).toBe("1a45dfa3");
    expect(readdirSync(await run("PNG frames", /-frames\/?$/)).filter((f) => f.endsWith(".png"))).toHaveLength(30);
    await key("Escape");
    await wait(200);
    await page.evaluate('__studio.open("0")');
    await inPage("original scene back", '__studio.currentId() === "0" && __studio.index()');
  }, 240_000);

  it("played without an error on the page", () => expect(errors).toEqual([]));
});
