// A theme or language switch changes the studio in place: nothing is made again, so an open dialog
// with text being typed in it and its focus, the selected layer, the playhead, the timeline's and
// the preview's zoom and pan, and every node the canvas draws stay. Afterwards no text in the old
// language and no color of the old theme is left on the canvas. Run with the mouse at 1440x900 and
// with a touch screen on a phone and a tablet each way up. It needs the built app (`pnpm
// build:studio`) and a Chrome, and is skipped without one.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { en } from "../../../apps/studio/src/i18n/en.ts";
import { vi } from "../../../apps/studio/src/i18n/vi.ts";
import { findChrome, launchChrome, type CdpBrowser, type CdpPage } from "../src/node/cdp.ts";
import { startPreview, studioAppDir, type Preview } from "../src/node/preview.ts";

const ready = (() => {
  try {
    findChrome();
    return studioAppDir() !== null;
  } catch {
    return false;
  }
})();

const SCENE = `import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 120,
  background: "#101010",
  setup(stage) {
    const box = stage.node({ name: "box", x: 100, y: 100, w: 160, h: 100, color: "#3366ff" });
    stage.node({ name: "title", x: 300, y: 60, w: 300, text: "Hello", fontSize: 40, color: "#ffffff" });
    return (frame) => {
      box.alpha = interpolate(frame, [0, 60], [0.5, 1]);
    };
  },
});
`;

/** Strings that read differently in English and Vietnamese, long enough not to be a code or a name. */
const ENGLISH_ONLY: string[] = [...new Set(Object.entries(en).flatMap(([key, text]) => (vi[key as keyof typeof vi] !== text && text.length > 3 && !text.includes("{{") ? [text] : [])))];

/** The dark theme's colors that the light theme does not use anywhere (the page's own palettes): none may be left on the canvas. */
const DARK_ONLY = `(() => {
  const { themes, looks } = __studioSettings.palettes;
  const hexes = (record) => Object.values(record).filter((v) => typeof v === "string" && v.startsWith("#")).map((h) => h.toLowerCase());
  const light = new Set([...hexes(themes.light.colors), ...hexes(looks.light)]);
  return [...new Set([...hexes(themes.dark.colors), ...hexes(looks.dark)])].filter((h) => !light.has(h));
})()`;

// Runs in the page: every node the renderer draws (the overlays too), marked or checked against the
// marks, the visible texts and fill colors. A color is the renderer's packed RGBA number.
const WALK = `(() => {
  const all = [];
  const walk = (n, shown) => {
    const visible = shown && !n.hidden && n.alpha > 0;
    all.push({ n, visible });
    for (const c of n.children) walk(c, visible);
  };
  walk(__renderer.root, true);
  return all;
})()`;

describe.skipIf(!ready)("a theme and language switch keeps the studio as it is", { timeout: 120_000 }, () => {
  let dir: string;
  let studio: Preview;
  let browser: CdpBrowser;
  let page: CdpPage;
  const errors: string[] = [];

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (what: string, is: () => boolean | Promise<boolean>, ms = 30_000) => {
    for (const start = Date.now(); Date.now() - start < ms; await wait(50)) if (await is()) return;
    throw new Error(`timed out: ${what}; errors: ${errors.join("; ")}`);
  };
  const inPage = (what: string, expression: string, ms?: number) => until(what, () => page.evaluate<boolean>(`!!(${expression})`).catch(() => false), ms);
  const place = (label: string) => page.evaluate<{ x: number; y: number; width: number; height: number } | null>(`__studioPlace(${JSON.stringify(label)})`);
  /** Presses a label with the mouse or a finger, once it has stopped moving (a sheet slides in). */
  const press = async (label: string, touch: boolean) => {
    await inPage(`"${label}" on the screen`, `__studioPlace(${JSON.stringify(label)})`);
    let r = await place(label);
    for (let i = 0; i < 40; i++) {
      await wait(100);
      const again = await place(label);
      if (again && r && JSON.stringify(again) === JSON.stringify(r)) break;
      r = again;
    }
    if (!r) throw new Error(`"${label}" left the screen`);
    const [x, y] = [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    if (touch) {
      await page.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 0, radiusX: 4, radiusY: 4, force: 1 }] });
      await page.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
      await page.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
      await page.call("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    }
  };

  /** With `REEL_SWITCH_SHOTS=<folder>`, a picture of the screen before and after the switch, to compare by eye. */
  const shot = async (name: string) => {
    const folder = process.env.REEL_SWITCH_SHOTS;
    if (!folder) return;
    mkdirSync(folder, { recursive: true });
    const { data } = await page.call<{ data: string }>("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(folder, `${name}.png`), Buffer.from(data, "base64"));
  };

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reel-test-studio-switch-")));
    writeFileSync(join(dir, "scene.ts"), SCENE);
    studio = await startPreview({ paths: [join(dir, "scene.ts")], port: 0, cacheDir: join(dir, ".reel/cache"), check: false, page: "studio" });
    browser = await launchChrome(findChrome());
    page = await browser.newPage();
    page.onLog((type, text) => type === "error" && errors.push(text));
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const sizes = [
    { name: "the mouse at 1440x900", width: 1440, height: 900, touch: false },
    { name: "a phone upright (390x844)", width: 390, height: 844, touch: true },
    { name: "a phone sideways (844x390)", width: 844, height: 390, touch: true },
    { name: "a tablet upright (820x1180)", width: 820, height: 1180, touch: true },
    { name: "a tablet sideways (1180x820)", width: 1180, height: 820, touch: true },
  ];

  for (const size of sizes)
    it(`with ${size.name}: the dialog, its typed text and focus, the selection, the playhead, the zooms and every node stay; nothing old is left`, async () => {
      const folder = `kept-${size.width}x${size.height}`;
      await page.call("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: size.touch ? 2 : 1, mobile: size.touch });
      await page.call("Emulation.setTouchEmulationEnabled", { enabled: size.touch, maxTouchPoints: size.touch ? 5 : 1 });
      await page.navigate(studio.url);
      await inPage("the scene", "globalThis.__studio?.index()?.all.length > 1", 30_000);
      await inPage("the splash gone", "!document.getElementById('splash')");
      // Start in English and dark, whatever the run before left.
      await page.evaluate("Promise.all([__studioSettings.setLang('en'), __studioSettings.setTheme('dark')])");
      await inPage("English", `__studioPlace(${JSON.stringify(en.export)}) || __studioPlace(${JSON.stringify(en.layers)}) || __studioPlace("Export")`);
      await inPage("no write going on", "!__studio.busy() && !__studio.loading()");

      // The state a person has made: a layer picked, the playhead moved, the timeline and the preview zoomed and panned.
      await page.evaluate(`(() => {
        __studio.select(__studio.index().all.find((i) => i.node.label === "title").key);
        __studio.seek(42);
        __studioViews.timeline.zoom.set(9);
        __studioViews.timeline.scroll.set(40);
        __studioViews.preview.set({ zoom: 2, panX: 30, panY: -20 });
        __studioViews.setDialog("new-project");
      })()`);
      // A slow machine may still be sliding the sheet in when the first press lands: press again until the field edits.
      const editing = "document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA'";
      for (let i = 0; i < 5 && !(await page.evaluate<boolean>(`!!(${editing})`)); i++) {
        await press(en.projectName, size.touch);
        await until("the name field editing", () => page.evaluate<boolean>(`!!(${editing})`), 3000).catch(() => {});
      }
      await inPage("the name field editing", editing);
      await page.call("Input.insertText", { text: folder });
      await wait(400);

      const before = await page.evaluate<string>(`(() => {
        globalThis.__marks = new WeakSet();
        const all = ${WALK};
        for (const { n } of all) __marks.add(n);
        globalThis.__focused = __active();
        globalThis.__views = __studioViews;
        return JSON.stringify({ selection: __studio.selection.now(), frame: __studio.frame.now(), zoom: __studioViews.timeline.zoom.now(), scroll: __studioViews.timeline.scroll.now(), preview: __studioViews.preview.now(), dialog: __studioViews.dialog(), nodes: all.length });
      })()`);

      await shot(`${size.width}x${size.height}-before`);
      await page.evaluate("Promise.all([__studioSettings.setLang('vi'), __studioSettings.setTheme('light')])");
      await inPage("Vietnamese on the screen", `__studioPlace(${JSON.stringify(vi.projectName)})`);
      await wait(600);
      await shot(`${size.width}x${size.height}-after`);

      const after = await page.evaluate<{ state: string; same: boolean; views: boolean; kept: number; total: number; texts: string[]; colors: number[]; made: string[] }>(`(() => {
        const all = ${WALK};
        const shown = all.filter((x) => x.visible);
        return {
          state: JSON.stringify({ selection: __studio.selection.now(), frame: __studio.frame.now(), zoom: __studioViews.timeline.zoom.now(), scroll: __studioViews.timeline.scroll.now(), preview: __studioViews.preview.now(), dialog: __studioViews.dialog(), nodes: all.length }),
          same: __active() === __focused,
          views: __studioViews === __views,
          kept: all.filter(({ n }) => __marks.has(n)).length,
          made: all.filter(({ n }) => !__marks.has(n)).map(({ n }) => { let p = n, path = []; while (p && path.length < 6) { path.push(p.text ? "T:" + p.text : (p.w|0) + "x" + (p.h|0)); p = p.parent; } return path.join(" < "); }),
          total: all.length,
          texts: shown.map(({ n }) => n.text).filter((t) => typeof t === "string" && t),
          colors: shown.map(({ n }) => n.color >>> 0),
        };
      })()`);
      const was = JSON.parse(before) as { nodes: number };
      const now = JSON.parse(after.state) as { nodes: number };
      // The same state, the same shell and the same focused field.
      expect({ ...now, nodes: 0 }).toEqual({ ...was, nodes: 0 });
      expect(after.views).toBe(true);
      expect(after.same).toBe(true);
      // Nothing made again: the nodes drawn before are the ones drawn now. A leaf may be (a label's text
      // and its box, a scroll bar sized again for the new text's length), a few in a hundred at most.
      // REEL_SWITCH_DEBUG=1 lists the nodes made again.
      if (process.env.REEL_SWITCH_DEBUG) console.log(size.name, after.kept, after.total, was.nodes, after.made.join("\n"));
      expect(after.kept / Math.max(after.total, was.nodes)).toBeGreaterThan(0.95);
      // No text left in English, no color of the dark theme.
      expect(after.texts.filter((t) => ENGLISH_ONLY.includes(t))).toEqual([]);
      const darkOnly = await page.evaluate<string[]>(DARK_ONLY);
      expect(darkOnly.length).toBeGreaterThan(5);
      const dark = new Set(darkOnly.map((h) => parseInt(h.slice(1), 16) >>> 0));
      expect(after.colors.filter((c) => dark.has(c)).map((c) => `#${c.toString(16).padStart(8, "0")}`)).toEqual([]);

      // The text typed before the switch is still in the field: the dialog creates the project it names.
      await press(vi.createProject, size.touch);
      await until(`${folder}/scene.ts written`, () => existsSync(join(dir, folder, "scene.ts")));
      expect(errors).toEqual([]);
    });
});
