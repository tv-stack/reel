// The static studio (`pnpm build:studio:static`) as a person uses it, served from a plain static
// host with no reel server and no special headers: it isolates itself with its service worker,
// keeps projects in the browser, compiles them there, and exports with WebCodecs. It needs the
// static build and a Chrome, and is skipped without them.
import { existsSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome, launchChrome, type CdpBrowser, type CdpPage } from "../src/node/cdp.ts";
import { FAKE_GALLERY, FAKE_PROJECT, installFakeGitHub } from "./fixtures/github-fake.ts";

const site = fileURLToPath(new URL("../../../apps/studio/dist-static/", import.meta.url));
const BASE = "/reel-studio/";
const ready = (() => {
  try {
    findChrome();
    return existsSync(join(site, "index.html")) && existsSync(join(site, "runtime/page.html"));
  } catch {
    return false;
  }
})();

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".mp4": "video/mp4" };
const KEYS: Record<string, number> = { Enter: 13, Escape: 27, Backspace: 8, End: 35 };

describe.skipIf(!ready)("the static studio", { timeout: 120_000 }, () => {
  let server: Server;
  let url: string;
  let browser: CdpBrowser;
  let page: CdpPage;
  const errors: string[] = [];
  /** A slow network for the next visits: every answer this late, the shell's list later still. */
  let slow = 0;

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (what: string, expression: string, ms = 60_000) => {
    for (const start = Date.now(); Date.now() - start < ms; await wait(100)) if (await page.evaluate<boolean>(`!!(${expression})`).catch(() => false)) return;
    const state = await page.evaluate("JSON.stringify({ error: __studio.error(), notice: __studio.notice(), current: __studio.currentId(), jobs: __studio.jobs() })").catch(String);
    throw new Error(`timed out: ${what}; page: ${state}; errors: ${errors.join("; ")}`);
  };
  const mouse = (type: string, x: number, y: number, buttons = 0) => page.call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
  const click = async (label: string) => {
    await until(`"${label}" on the screen`, `__studioPlace(${JSON.stringify(label)})`);
    // A dialog may still be on its way to its place: wait until two reads agree.
    const place = () => page.evaluate<{ x: number; y: number; width: number; height: number } | null>(`__studioPlace(${JSON.stringify(label)})`);
    await wait(300);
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
  const key = async (name: string) => {
    const code = KEYS[name] ?? name.toUpperCase().charCodeAt(0);
    const text = name === "Enter" ? "\r" : name.length === 1 ? name : undefined;
    await page.call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: name, windowsVirtualKeyCode: code, text });
    await page.call("Input.dispatchKeyEvent", { type: "keyUp", key: name, windowsVirtualKeyCode: code });
  };
  const type = async (text: string) => {
    for (const ch of text) await key(ch);
  };
  const idle = () => until("no write going on", "!__studio.busy() && !__studio.loading()");
  const open = async () => {
    await page.navigate(url);
    await until("the studio", "globalThis.__studio && !__studio.loading() && crossOriginIsolated");
  };

  beforeAll(async () => {
    // A plain static host: files under the base, nothing else, no headers of its own.
    server = createServer(async (req, res) => {
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      if (slow) await wait(path.endsWith("/shell.json") ? slow * 20 : slow);
      if (!path.startsWith(BASE) || path.includes("..")) return void res.writeHead(404).end();
      let file = join(site, path.slice(BASE.length));
      if (path.endsWith("/")) file = join(file, "index.html");
      if (!existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}${BASE}`;
    browser = await launchChrome(findChrome());
    page = await browser.newPage();
    page.onLog((kind, text) => kind === "error" && errors.push(text));
    await page.setViewport(1440, 900);
    await open();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  it("isolates itself on a plain host and opens on the projects when there is none", async () => {
    expect(await page.evaluate("crossOriginIsolated")).toBe(true);
    expect(await page.evaluate("__studio.local && !!__studio.projects")).toBe(true);
    await until("the projects dialog", '__studioPlace("Import zip") && __studioPlace("Open a copy: title-intro")');
    // The compiler's WebAssembly loads with the first project, not with the app.
    expect(await page.evaluate("performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.wasm')).length")).toBe(0);
    await key("Escape");
    await wait(400);
  });

  it("keeps the projects closed when the language or the theme changes", async () => {
    // A switch of either draws the app again; with no project open, that must not reopen the
    // projects a person has just closed.
    const projectsShown = '__studioPlace("Import zip") || __studioPlace("Nhập zip")';
    await until("the projects closed", `!(${projectsShown})`);
    for (const [press, after] of [
      ["Language", "Ngôn ngữ"],
      ["Ngôn ngữ", "Language"],
      ["Light theme", "Dark theme"],
      ["Dark theme", "Light theme"],
    ]) {
      await click(press);
      await until(`"${after}" on the screen`, `__studioPlace(${JSON.stringify(after)})`);
      await wait(600);
      expect(await page.evaluate<boolean>(`!!(${projectsShown})`), `after "${press}"`).toBe(false);
    }
  });

  it("makes a new project from a template and opens it", async () => {
    await idle();
    await click("New project");
    await click("Project name");
    await type("first-video");
    await click("Create project");
    await until("the new project rendered", '__studio.current()?.name === "first-video" && __studio.index()?.all.length > 0');
    expect(await page.evaluate("__studio.code()?.text.includes('defineComposition')")).toBe(true);
  });

  it("pastes an AI chat's answer as a new project, fenced among text", async () => {
    await idle();
    await click("New project");
    await click("Paste / Import code");
    await click("Project name");
    await type("ai-answer");
    await click("Composition code");
    await until("the code field focused", "document.activeElement?.tagName === 'TEXTAREA'");
    const answer =
      "Here it is:\n\n```ts\n" +
      `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 20, background: "#101014",
  props: { headline: "From the chat" },
  setup(stage, props) {
    stage.node({ name: "headline", x: 40, y: 150, w: 560, text: props.headline, fontSize: 40, lineHeight: 48, color: "#ffffff" });
  },
});` +
      "\n```\n\nIt shows a headline.";
    await page.call("Input.insertText", { text: answer });
    await click("Import & open");
    await until("the answer rendered", '__studio.current()?.name === "ai-answer" && __studio.config()?.props?.headline === "From the chat"');
    const code = await page.evaluate<string>("__studio.code().text");
    expect(code).not.toContain("Here it is");
    expect(code).toContain('props: { headline: "From the chat" }');
  });

  it("inserts a preset into the browser project", async () => {
    await idle();
    await page.evaluate("__studio.seek(2)");
    await click("Presets");
    await click("Insert Lower third");
    await until("the preset in the code", '__studio.code()?.text.includes("Lower third")');
    await until("its layer rendered", '__studio.index()?.all.some((i) => i.node.label === "Lower third") && !__studio.busy()');
    await click("Inspector");
  });

  it("imports a project from a GitHub address: its code, data and public files", async () => {
    await idle();
    await page.evaluate(installFakeGitHub({ "ada/films": FAKE_PROJECT, "vie-stack/reel-gallery": FAKE_GALLERY }));
    await click("New project");
    await click("From GitHub");
    await click("GitHub address");
    await page.call("Input.insertText", { text: "https://github.com/ada/films/tree/main/videos/neon" });
    await click("Import from GitHub");
    await until("the pulled project rendered", '__studio.current()?.name === "neon" && __studio.index()?.all.some((i) => i.node.label === "headline")');
    expect(await page.evaluate("__studio.assets().map((a) => a.src)")).toEqual(["/dot.png"]);
    expect(await page.evaluate("__studio.error()")).toBeNull();
    // The project's files, read from its zip's central directory (name length at 28, name at 46).
    const files = await page.evaluate<string[]>(`__studio.projects.api.exportZip(__studio.currentId()).then(async (z) => {
      const b = new Uint8Array(await z.blob.arrayBuffer()), v = new DataView(b.buffer), out = [];
      for (let i = 0; i + 46 < b.length; i++) if (v.getUint32(i, true) === 0x02014b50) out.push(new TextDecoder().decode(b.subarray(i + 46, i + 46 + v.getUint16(i + 28, true))));
      return out.sort();
    })`);
    expect(files).toEqual(["data.json", "public/dot.png", "scene.ts"]);
  });

  it("opens a copy of a gallery entry with the same pull", async () => {
    await idle();
    await click("Gallery");
    await click("Open a copy: Neon");
    await until("the entry's project rendered", '__studio.current()?.name === "neon-2" && __studio.index()?.all.some((i) => i.node.label === "headline")');
    // The gallery closes once the copy is open.
    await until("the gallery closed", '!__studioPlace("Open a copy: Neon") && !__studioPlace("Share to gallery")');
    expect((await page.evaluate<string[]>("globalThis.__githubCalls")).some((c) => /reel-gallery\/main\/index\.json/.test(c))).toBe(true);
  });

  it("prepares a gallery entry: the project's zip, the entry's two files, and GitHub's upload page", async () => {
    await idle();
    // Downloads by name: the link the studio clicks, and the blob behind its address.
    await page.evaluate(`(() => {
      const urls = new Map(), make = URL.createObjectURL;
      URL.createObjectURL = (b) => { const u = make(b); urls.set(u, b); return u; };
      globalThis.__downloads = []; globalThis.__opened = [];
      globalThis.open = (u) => (globalThis.__opened.push(u), null);
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) return void globalThis.__downloads.push({ name: this.download, blob: urls.get(this.href) }); return click.call(this); };
      return true;
    })()`);
    await click("Gallery");
    await click("Share to gallery");
    await click("Download project");
    await until("the project's zip", "globalThis.__downloads.length === 1");
    expect(await page.evaluate("globalThis.__downloads[0].name")).toBe("neon-2.zip");
    await click("GitHub user name");
    await type("ada");
    await click("Repository address (or its project folder)");
    await page.call("Input.insertText", { text: "https://github.com/ada/neon" });
    await click("Download entry files");
    await until("the entry's two files", "globalThis.__downloads.length === 3");
    expect(await page.evaluate("globalThis.__downloads.map((d) => d.name)")).toEqual(["neon-2.zip", "ada-neon-2.json", "ada-neon-2.jpg"]);
    const entry = JSON.parse(await page.evaluate<string>("globalThis.__downloads[1].blob.text()"));
    expect(entry).toEqual({ title: "neon-2", author: "ada", description: "", url: "https://github.com/ada/neon", thumbnail: "ada-neon-2.jpg" });
    expect(await page.evaluate("[globalThis.__downloads[2].blob.type, globalThis.__downloads[2].blob.size > 1000 && globalThis.__downloads[2].blob.size <= 200 * 1024]")).toEqual(["image/jpeg", true]);
    await click("Open the upload page");
    expect(await page.evaluate("globalThis.__opened")).toEqual(["https://github.com/vie-stack/reel-gallery/upload/main/entries"]);
    await key("Escape");
    await wait(400);
  });

  it("keeps the projects and their edits after a reload", async () => {
    await open();
    await until("every project listed", "__studio.compositions().length === 4");
    const names = await page.evaluate<string[]>("__studio.projects.list().map((p) => p.name).sort()");
    expect(names).toEqual(["ai-answer", "first-video", "neon", "neon-2"]);
    await page.evaluate('__studio.open(__studio.compositions().find((c) => c.name === "ai-answer").id)');
    await until("the edit kept", '__studio.code()?.text.includes("Lower third") && __studio.index()?.all.some((i) => i.node.label === "Lower third")');
  });

  it("exports a short WebM in the browser and hands it over as a download", async () => {
    await idle();
    await page.evaluate("globalThis.__blobs = []; const make = URL.createObjectURL; URL.createObjectURL = (b) => (globalThis.__blobs.push(b), make(b)); true");
    await click("Export");
    await click("WebM");
    await click("Export");
    await until("the export done", "__studio.jobs().at(-1)?.status === 'done'", 90_000);
    const base64 = await page.evaluate<string>(
      "(async () => { const b = globalThis.__blobs.at(-1); const bytes = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); })()",
    );
    const bytes = Buffer.from(base64, "base64");
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
    const track = (await input.getPrimaryVideoTrack())!;
    expect(track.codec).toBe("vp9");
    expect([track.displayWidth, track.displayHeight]).toEqual([640, 360]);
    expect(await input.computeDuration()).toBeCloseTo(20 / 30, 1);
    await key("Escape");
  });

  it("exports an MP4 with the scene's audio, from a sound uploaded into the project", async () => {
    await idle();
    const code = `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 320, height: 180, fps: 30, durationInFrames: 30, background: "#000000",
  audio: [{ src: "/tone.wav", volume: 0.5 }],
  setup(stage) {
    stage.node({ name: "box", x: 100, y: 50, w: 120, h: 80, color: "#5fa1f3" });
  },
});`;
    await page.evaluate(`__studio.createComposition({ name: "with-sound", template: "code", code: ${JSON.stringify(code)} })`);
    await until("the project open", '__studio.current()?.name === "with-sound"');
    // One second of a 440 Hz tone as 16-bit mono WAV, made in the page.
    await page.evaluate(`(async () => {
      const rate = 48000, n = rate, data = new DataView(new ArrayBuffer(44 + n * 2));
      const text = (at, s) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
      text(0, "RIFF"); data.setUint32(4, 36 + n * 2, true); text(8, "WAVEfmt "); data.setUint32(16, 16, true);
      data.setUint16(20, 1, true); data.setUint16(22, 1, true); data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true);
      data.setUint16(32, 2, true); data.setUint16(34, 16, true); text(36, "data"); data.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) data.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 440) * 12000, true);
      await __studio.upload([{ name: "tone.wav", data: new Blob([data.buffer], { type: "audio/wav" }) }]);
    })()`);
    await until("the sound listed", '__studio.assets().some((a) => a.src === "/tone.wav")');
    await page.evaluate('__studio.startExport({ kind: "video", output: "with-sound.mp4", quality: "low" })');
    await until("the export done", "__studio.jobs().at(-1)?.output === 'with-sound.mp4' && __studio.jobs().at(-1).status === 'done'", 90_000);
    const base64 = await page.evaluate<string>(
      "(async () => { const b = globalThis.__blobs.at(-1); const bytes = new Uint8Array(await b.arrayBuffer()); let s = ''; for (const x of bytes) s += String.fromCharCode(x); return btoa(s); })()",
    );
    const input = new Input({ source: new BufferSource(Buffer.from(base64, "base64")), formats: ALL_FORMATS });
    expect((await input.getPrimaryVideoTrack())?.codec).toBe("avc");
    // AAC where the browser has an AAC encoder (not Chromium on Linux), else Opus, as in `reel render`.
    expect(["aac", "opus"]).toContain((await input.getPrimaryAudioTrack())?.codec);
  });

  it("ran without an error on the page", () => expect(errors).toEqual([]));

  it("is an installable web app: its manifest, its icons and the app shell kept for offline use", async () => {
    const manifest = await page.evaluate<{ display: string; start_url: string; icons: { src: string; sizes: string; purpose?: string }[] }>(
      "fetch(document.querySelector('link[rel=manifest]').href).then((r) => r.json())",
    );
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("./");
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      const ok = await page.evaluate<boolean>(`fetch(new URL(${JSON.stringify(icon.src)}, document.querySelector('link[rel=manifest]').href)).then((r) => r.ok && r.headers.get("content-type").startsWith("image/"))`);
      expect(ok, icon.src).toBe(true);
    }
    expect(await page.evaluate<boolean>("!!document.querySelector('meta[name=theme-color]')?.content")).toBe(true);
    // The worker keeps the app shell in its own cache once the studio is up; its list goes in last.
    const kept = (path: string) => `caches.keys().then(async (k) => { const n = k.find((n) => n.startsWith('reel-studio-')); return !!n && !!(await (await caches.open(n)).match(location.origin + '/reel-studio/${path}')); })`;
    await until("the page kept", kept(""));
    await until("the whole shell kept", kept("shell.json"));
  });

  it("a first visit on a slow network ends in the full studio, not the demo", async () => {
    // A new profile: no worker yet. Every answer comes 300 ms late and the shell's list 6 s late,
    // longer than the first visit used to wait for the worker before it loaded the page again.
    const cold = await browser.newPage();
    slow = 300;
    try {
      await cold.setViewport(1440, 900);
      const started = Date.now();
      void cold.navigate(url).catch(() => {});
      const state = () => cold.evaluate<{ isolated: boolean; local?: boolean; loading?: boolean }>("({ isolated: crossOriginIsolated, local: globalThis.__studio?.local, loading: globalThis.__studio?.loading() })").catch(() => null);
      let last = await state();
      while (!(last?.local !== undefined && last.loading === false) && Date.now() - started < 90_000) {
        await wait(250);
        last = await state();
      }
      expect(last).toEqual({ isolated: true, local: true, loading: false });
    } finally {
      slow = 0;
      await cold.close();
    }
  });

  describe("on a phone", () => {
    const touch = (type: string, points: { x: number; y: number }[]) => page.call("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });
    const tap = async (label: string, exact = false) => {
      const find = `__studioPlace(${JSON.stringify(label)}, ${exact})`;
      await until(`"${label}" on the screen`, find);
      let r = await page.evaluate<{ x: number; y: number; width: number; height: number }>(find);
      for (let i = 0; i < 40; i++) {
        await wait(100);
        const again = await page.evaluate<{ x: number; y: number; width: number; height: number }>(find);
        if (JSON.stringify(again) === JSON.stringify(r)) break;
        r = again;
      }
      await touch("touchStart", [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }]);
      await touch("touchEnd", []);
    };

    beforeAll(async () => {
      // A phone: a touch screen, and no File System Access (the projects stay in the browser).
      await page.call("Page.addScriptToEvaluateOnNewDocument", { source: "delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker;" });
      await page.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await page.call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await open();
      await until("a project open", "__studio.current() && __studio.index()?.all.length > 0");
    }, 120_000);

    it("keeps projects in the browser, with no Open folder", async () => {
      expect(await page.evaluate("typeof showDirectoryPicker")).toBe("undefined");
      expect(await page.evaluate("__studioViews.form()")).toBe("phone");
      await tap("More", true);
      await tap("Projects", true);
      await until("the projects dialog", '__studioPlace("Import zip")');
      expect(await page.evaluate('!!__studioPlace("Open folder")')).toBe(false);
      await key("Escape");
      await until("the projects dialog closed", '!__studioPlace("Import zip")');
    });

    it("hands an export to the share sheet, with saving to the device beside it", async () => {
      await idle();
      await page.evaluate(`(() => {
        globalThis.__shared = [];
        navigator.canShare = (data) => !!data?.files?.length;
        navigator.share = async (data) => void globalThis.__shared.push(...data.files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
        return true;
      })()`);
      await page.evaluate('__studio.open(__studio.compositions().find((c) => c.name === "with-sound").id)');
      await until("the short project", '__studio.current()?.name === "with-sound" && !__studio.loading()');
      await tap("Export", true);
      await until("the export dialog", '__studioPlace("WebM")');
      await tap("WebM");
      const jobs = await page.evaluate<number>("__studio.jobs().length");
      await tap("Export", true);
      await until("the export done", `__studio.jobs().length > ${jobs} && __studio.jobs().at(-1).status === 'done'`, 90_000);
      expect(await page.evaluate('!!__studioPlace("Save to device", true)')).toBe(true);
      await tap("Share", true);
      await until("the file shared", "globalThis.__shared.length === 1");
      const shared = await page.evaluate<{ name: string; type: string; size: number }>("globalThis.__shared[0]");
      expect(shared.name).toMatch(/\.webm$/);
      expect(shared.type).toBe("video/webm");
      expect(shared.size).toBeGreaterThan(100);
      expect(await page.evaluate('!!__studioPlace("Save to device", true)')).toBe(false);
      await key("Escape");
      expect(errors).toEqual([]);
    });

    it("opens with no network once installed", async () => {
      await page.call("Network.enable", {});
      await page.call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      try {
        await page.navigate(url);
        await until("the studio offline", "globalThis.__studio && crossOriginIsolated");
        expect(await page.evaluate("navigator.onLine")).toBe(false);
        expect(await page.evaluate("typeof __studio.compositions")).toBe("function");
      } finally {
        await page.call("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      }
    });
  });
});
