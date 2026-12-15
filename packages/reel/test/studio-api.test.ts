// Integration tests for Reel Studio server APIs (`/api/inspect`, `/api/file`, `/api/patch`,
// `/api/assets`, `/api/render`), self-write watcher suppression, `reel studio` CLI alias, and
// live player `inspect` / `override` / `capture` protocol in headless Chromium.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome, launchChrome } from "../src/node/cdp.ts";
import { startPreview, type Preview } from "../src/node/preview.ts";
import { etagOf } from "../src/node/studio/patch.ts";
import type { SceneSnapshot } from "../src/studio/protocol.ts";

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

/** Collects parsed SSE events from `/events` until aborted. */
function subscribeEvents(baseUrl: string): { events: Record<string, unknown>[]; waitFor: (pred: (e: Record<string, unknown>) => boolean, ms?: number) => Promise<Record<string, unknown>>; close: () => void } {
  const controller = new AbortController();
  const events: Record<string, unknown>[] = [];
  const waiters: { pred: (e: Record<string, unknown>) => boolean; resolve: (e: Record<string, unknown>) => void }[] = [];

  void (async () => {
    try {
      const res = await fetch(`${baseUrl}events`, { signal: controller.signal });
      const reader = res.body?.getReader();
      if (!reader) return;
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (;;) {
          const idx = buf.indexOf("\n\n");
          if (idx < 0) break;
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of chunk.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const ev = JSON.parse(line.slice(6)) as Record<string, unknown>;
            events.push(ev);
            for (let i = waiters.length - 1; i >= 0; i--) {
              if (waiters[i]!.pred(ev)) {
                waiters[i]!.resolve(ev);
                waiters.splice(i, 1);
              }
            }
          }
        }
      }
    } catch {
      // Closed via AbortController.
    }
  })();

  const waitFor = (pred: (e: Record<string, unknown>) => boolean, ms = 30_000) => {
    const existing = events.find(pred);
    if (existing) return Promise.resolve(existing);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const entry = { pred, resolve: (ev: Record<string, unknown>) => { clearTimeout(t); resolve(ev); } };
      const t = setTimeout(() => {
        const i = waiters.indexOf(entry);
        if (i >= 0) waiters.splice(i, 1);
        reject(new Error(`timed out waiting for SSE event (saw ${events.length} events)`));
      }, ms);
      waiters.push(entry);
    });
  };

  return { events, waitFor, close: () => controller.abort() };
}

// 1x1 red PNG bytes for asset upload + dimension parsing tests.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
);

describe("studio server APIs (no browser required)", () => {
  let dir = "";
  let studio: Preview;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "reel-studio-api-"));
    writeFileSync(join(dir, "data.json"), JSON.stringify({ title: "Studio API" }, null, 2) + "\n");
    writeFileSync(
      join(dir, "scene.ts"),
      `import { defineComposition, interpolate } from "@js-stack/reel";
import data from "./data.json";

export default defineComposition({
  width: 640,
  height: 360,
  fps: 30,
  durationInFrames: 60,
  background: "#101820",
  setup(stage) {
    // Title node
    const title = stage.node({ x: 80, y: 120, text: data.title, fontSize: 48, color: "#ffffff" });
    stage.sequence({ from: 15, durationInFrames: 30 }, (s) => {
      s.node({ x: 80, y: 220, w: 120, h: 40, color: "#ff7a00" });
    });
    return (frame) => {
      title.alpha = interpolate(frame, [0, 15], [0, 1]);
    };
  },
});
`,
    );
    studio = await startPreview({
      paths: [join(dir, "scene.ts")],
      port: 0,
      cacheDir: join(dir, ".reel/cache"),
      check: false,
    });
  }, 30_000);

  afterAll(async () => {
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads and writes project files via /api/file with etag checks, boundary guards, and self-write suppression", async () => {
    const getRes = await fetch(`${studio.url}api/file?id=0`);
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as { ok: boolean; path: string; text: string; etag: string };
    expect(body.ok).toBe(true);
    expect(body.path).toBe("scene.ts");
    expect(body.etag).toBe(etagOf(body.text));

    // Path traversal outside project root is rejected with 403.
    const badPath = await fetch(`${studio.url}api/file?id=0&path=../secret.ts`);
    expect(badPath.status).toBe(403);

    // Stale etag returns 409 conflict.
    const stale = await fetch(`${studio.url}api/file?id=0&path=scene.ts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: body.text, etag: "stale-etag" }),
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("etag-mismatch");

    // Subscribe to SSE and test self-write watcher suppression:
    // 1. `suppressReload: true` writes without emitting any `reload` SSE event.
    const sse = subscribeEvents(studio.url);
    try {
      await new Promise((r) => setTimeout(r, 100));
      const updated1 = body.text.replace("#101820", "#111922");
      const w1 = await fetch(`${studio.url}api/file?id=0&path=scene.ts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: updated1, etag: body.etag, suppressReload: true }),
      });
      expect(w1.status).toBe(200);
      const w1Json = (await w1.json()) as { ok: boolean; etag: string; version: number };
      await new Promise((r) => setTimeout(r, 250));
      expect(sse.events.filter((e) => e.type === "reload")).toHaveLength(0);

      // 2. Normal write (`suppressReload: false`) emits exactly ONE `reload` event (no watcher echo).
      const updated2 = updated1.replace("#111922", "#122030");
      const w2 = await fetch(`${studio.url}api/file?id=0&path=scene.ts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: updated2, etag: w1Json.etag }),
      });
      expect(w2.status).toBe(200);
      await sse.waitFor((e) => e.type === "reload");
      await new Promise((r) => setTimeout(r, 250));
      expect(sse.events.filter((e) => e.type === "reload")).toHaveLength(1);
    } finally {
      sse.close();
    }
  });

  it("applies AST patches via /api/patch and protects expressions + etags", async () => {
    const fileRes = (await (await fetch(`${studio.url}api/file?id=0&path=scene.ts`)).json()) as { text: string; etag: string };
    const lines = fileRes.text.split("\n");
    const titleLine = lines.findIndex((l) => l.includes("stage.node({ x: 80, y: 120")) + 1;
    const titleCol = lines[titleLine - 1]!.indexOf("stage.node") + 1;

    // Expression-protected `alpha` (mutated in `return (frame) => { title.alpha = ... }`) returns 422.
    const prot = await fetch(`${studio.url}api/patch?id=0`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "setProp",
        target: { file: "scene.ts", line: titleLine, column: titleCol },
        prop: "alpha",
        value: 0.5,
        etag: fileRes.etag,
      }),
    });
    expect(prot.status).toBe(422);
    expect(((await prot.json()) as { error: { code: string } }).error.code).toBe("expression-protected");

    // Literal `x` patch succeeds and updates the file.
    const ok = await fetch(`${studio.url}api/patch?id=0`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "setProp",
        target: { file: "scene.ts", line: titleLine, column: titleCol },
        prop: "x",
        value: 140,
        etag: fileRes.etag,
      }),
    });
    expect(ok.status).toBe(200);
    const okJson = (await ok.json()) as { ok: boolean; file: string; changed: boolean; etag: string };
    expect(okJson.ok).toBe(true);
    expect(okJson.changed).toBe(true);
    expect(readFileSync(join(dir, "scene.ts"), "utf8")).toContain("x: 140");

    // JSON-bound `text` patch updates `data.json`.
    const dataPatch = await fetch(`${studio.url}api/patch?id=0`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        op: "setProp",
        target: { file: "scene.ts", line: titleLine, column: titleCol },
        prop: "text",
        value: "Patched JSON",
        etag: okJson.etag,
      }),
    });
    expect(dataPatch.status).toBe(200);
    const dpJson = (await dataPatch.json()) as { file: string };
    expect(dpJson.file).toBe("data.json");
    expect(JSON.parse(readFileSync(join(dir, "data.json"), "utf8")).title).toBe("Patched JSON");
  });

  it("lists and uploads public/ assets via /api/assets and serves them immediately", async () => {
    const empty = (await (await fetch(`${studio.url}api/assets?id=0`)).json()) as { ok: boolean; assets: unknown[] };
    expect(empty.ok).toBe(true);
    expect(empty.assets).toEqual([]);

    const sse = subscribeEvents(studio.url);
    try {
      await new Promise((r) => setTimeout(r, 80));
      // Raw binary upload of a 1x1 PNG creates `public/` automatically.
      const up = await fetch(`${studio.url}api/assets?id=0&name=logo.png`, {
        method: "POST",
        headers: { "content-type": "image/png" },
        body: TINY_PNG,
      });
      expect(up.status).toBe(201);
      const upJson = (await up.json()) as { ok: boolean; asset: { src: string; kind: string; width?: number; height?: number; size: number } };
      expect(upJson.asset).toMatchObject({ src: "/logo.png", kind: "image", width: 1, height: 1, size: TINY_PNG.length });

      // SSE notified of uploaded asset.
      const ev = await sse.waitFor((e) => e.type === "assets");
      expect(ev.action).toBe("uploaded");

      // Conflict when uploading same name without overwrite.
      const dup = await fetch(`${studio.url}api/assets?id=0&name=logo.png`, { method: "POST", body: TINY_PNG });
      expect(dup.status).toBe(409);

      // JSON base64 upload with nested subfolder.
      const up2 = await fetch(`${studio.url}api/assets?id=0`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "icons/dot.png", dataBase64: TINY_PNG.toString("base64") }),
      });
      expect(up2.status).toBe(201);

      // Path escape rejected.
      const esc = await fetch(`${studio.url}api/assets?id=0&name=../escape.png`, { method: "POST", body: TINY_PNG });
      expect(esc.status).toBe(400);

      // Listing returns both assets with dimensions.
      const listed = (await (await fetch(`${studio.url}api/assets?id=0`)).json()) as { assets: { src: string }[] };
      expect(listed.assets.map((a) => a.src)).toEqual(["/icons/dot.png", "/logo.png"]);

      // Newly uploaded asset is immediately served by the composition's static server.
      const comps = (await (await fetch(`${studio.url}api/compositions`)).json()) as { url: string }[];
      const served = await fetch(`${comps[0]!.url}logo.png`);
      expect(served.status).toBe(200);
      expect(Buffer.from(await served.arrayBuffer()).equals(TINY_PNG)).toBe(true);
    } finally {
      sse.close();
    }
  });

  it("resolves loc: source locations and AST prop metadata via /api/inspect", async () => {
    const src = readFileSync(join(dir, "scene.ts"), "utf8");
    const lines = src.split("\n");
    const titleLine = lines.findIndex((l) => l.includes("stage.node(")) + 1;
    const titleCol = lines[titleLine - 1]!.indexOf("stage.node") + 1;
    const fakeSnapshot: SceneSnapshot = {
      frame: 10,
      config: { width: 640, height: 360, fps: 30, durationInFrames: 60 },
      audioTracks: [],
      nodes: [
        {
          id: 2,
          parentId: null,
          label: 'text "Patched JSON"',
          path: 'text "Patched JSON"',
          screenRect: { x: 140, y: 120, w: 200, h: 56 },
          worldAlpha: 1,
          worldScale: 1,
          visible: true,
          props: {
            x: 140, y: 120, w: 200, h: 56, scale: 1, pivotX: 0.5, pivotY: 0.5, alpha: 1,
            hidden: false, clip: false, color: 0xffffffff, colorEnd: 0, gradient: "vertical",
            radius: 0, border: null, shadow: null, src: null, fit: "fill", text: "Patched JSON",
            fontSize: 48, fontFamily: "sans-serif", fontWeight: "normal", lineHeight: 0,
            maxLines: 0, textAlign: "left", layout: null, gap: 0, padding: [0, 0, 0, 0],
            justify: "start", align: "start",
          },
          meta: { kind: "node", wrap: false, at: `loc:${join(dir, "scene.ts")}:${titleLine}:${titleCol}` },
          children: [],
        },
      ],
    };

    const res = await fetch(`${studio.url}api/inspect?id=0`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: fakeSnapshot }),
    });
    expect(res.status).toBe(200);
    const inspected = (await res.json()) as {
      ok: boolean;
      nodes: { source?: { file: string; line: number; props: Record<string, { kind: string; editable: boolean }> } }[];
    };
    expect(inspected.ok).toBe(true);
    const nodeSource = inspected.nodes[0]!.source!;
    expect(nodeSource.file).toBe("scene.ts");
    expect(nodeSource.line).toBe(titleLine);
    expect(nodeSource.props.x).toMatchObject({ kind: "literal", editable: true });
    expect(nodeSource.props.text).toMatchObject({ kind: "data", editable: true });
    expect(nodeSource.props.alpha).toMatchObject({ kind: "expression", editable: false });
  });
});

describe.skipIf(!hasChrome())("studio player & export APIs in headless Chromium", () => {
  let dir = "";
  let studio: Preview;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "reel-studio-browser-"));
    mkdirSync(join(dir, "public"), { recursive: true });
    copyFileSync(join(fixtures, "scene.ts"), join(dir, "scene.ts"));
    copyFileSync(join(fixtures, "solid.tsx"), join(dir, "solid.tsx"));
    copyFileSync(join(fixtures, "react.tsx"), join(dir, "react.tsx"));
    copyFileSync(join(fixtures, "long.ts"), join(dir, "long.ts"));
    studio = await startPreview({
      paths: [join(dir, "scene.ts"), join(dir, "solid.tsx"), join(dir, "react.tsx"), join(dir, "long.ts")],
      port: 0,
      cacheDir: join(dir, ".reel/cache"),
      check: false,
    });
  }, 60_000);

  afterAll(async () => {
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("inspects Stage TS, Solid TSX, and React TSX scenes (including <Sequence> meta + source locations), applies live overrides, and captures canvas pixels", async () => {
    const comps = (await (await fetch(`${studio.url}api/compositions`)).json()) as { id: string; name: string; url: string }[];
    const browser = await launchChrome(findChrome());
    try {
      for (const comp of comps.slice(0, 3)) {
        const page = await browser.newPage();
        await page.navigate(comp.url);
        const ready = await page.evaluate<boolean>(`
          new Promise((resolve) => {
            const t0 = performance.now();
            const tick = () => {
              if (window.__reelPlayer) resolve(true);
              else if (performance.now() - t0 > 20000) resolve(false);
              else setTimeout(tick, 20);
            };
            tick();
          })`);
        expect(ready, comp.name).toBe(true);

        const snap = await page.evaluate<SceneSnapshot>("window.__reelPlayer.inspect(10)");
        expect(snap.frame).toBe(10);
        expect(snap.nodes.length).toBeGreaterThan(0);

        // Flatten tree and verify sequence annotation exists in Stage TS, Solid TSX, and React TSX!
        const flat: SceneSnapshot["nodes"] = [];
        const walk = (list: SceneSnapshot["nodes"]) => {
          for (const n of list) {
            flat.push(n);
            walk(n.children);
          }
        };
        walk(snap.nodes);
        const sequences = flat.filter((n) => n.meta.kind === "sequence");
        expect(sequences.length, `${comp.name} should annotate sequences`).toBeGreaterThan(0);
        expect(sequences[0]!.meta.run).toBeDefined();

        // Resolve via server `/api/inspect` and verify source file + AST prop metadata.
        const inspectRes = await fetch(`${studio.url}api/inspect?id=${comp.id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ snapshot: snap }),
        });
        expect(inspectRes.status).toBe(200);
        const resolved = (await inspectRes.json()) as { ok: boolean; nodes: { source?: { file: string; line: number; props: Record<string, unknown> }; children: unknown[] }[] };
        const flatResolved: { source?: { file: string; line: number; props: Record<string, unknown> } }[] = [];
        const walkR = (list: { source?: { file: string; line: number; props: Record<string, unknown> }; children: unknown[] }[]) => {
          for (const n of list) {
            flatResolved.push(n);
            walkR(n.children as typeof list);
          }
        };
        walkR(resolved.nodes);
        const withSource = flatResolved.filter((n) => n.source?.file && n.source.line > 0);
        expect(withSource.length, `${comp.name} should resolve node source locations`).toBeGreaterThan(0);

        // Live prop override without touching disk, then clear-overrides reverts it.
        const target = flat.find((n) => n.meta.kind === "node" && n.visible)!;
        const origX = target.screenRect.x;
        const diskBefore = readFileSync(join(dir, comp.name.split("/").pop()!), "utf8");
        await page.evaluate(`window.__reelPlayer.override(${target.id}, { x: 333 })`);
        const afterOv = await page.evaluate<SceneSnapshot>("window.__reelPlayer.inspect()");
        const findById = (list: SceneSnapshot["nodes"]): SceneSnapshot["nodes"][number] | undefined => {
          for (const n of list) {
            if (n.id === target.id) return n;
            const c = findById(n.children);
            if (c) return c;
          }
          return undefined;
        };
        expect(findById(afterOv.nodes)!.props.x).toBe(333);
        expect(readFileSync(join(dir, comp.name.split("/").pop()!), "utf8")).toBe(diskBefore);

        await page.evaluate("window.__reelPlayer.clearOverrides()");
        const afterClear = await page.evaluate<SceneSnapshot>("window.__reelPlayer.inspect()");
        expect(findById(afterClear.nodes)!.screenRect.x).toBe(origX);

        // Capture frame surface (`rgba` and `bitmap`).
        const cap = await page.evaluate<{ w: number; h: number; rgbaLen: number; hasBitmap: boolean }>(`
          (async () => {
            const r = await window.__reelPlayer.capture("rgba");
            const b = await window.__reelPlayer.capture("bitmap");
            const hasBitmap = !!b.bitmap && b.bitmap.width === r.width;
            b.bitmap?.close();
            return { w: r.width, h: r.height, rgbaLen: r.rgba.byteLength, hasBitmap };
          })()`);
        expect(cap.w).toBe(snap.config.width);
        expect(cap.h).toBe(snap.config.height);
        expect(cap.rgbaLen).toBe(snap.config.width * snap.config.height * 4);
        expect(cap.hasBitmap).toBe(true);

        // Also verify postMessage `inspect`, `override`, and `capture` commands from a host page.
        if (comp.id === "0") {
          const pm = await page.evaluate<{ inspectedFrame: number; overriddenX: number; capturedW: number }>(`
            new Promise((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error("postMessage timeout")), 10000);
              let stage = 0;
              let inspectedFrame = -1;
              let overriddenX = -1;
              const onMsg = (ev) => {
                const m = ev.data && ev.data.reel;
                if (!m) return;
                if (m.type === "inspected" && m.requestId === "pm1" && stage === 0) {
                  inspectedFrame = m.snapshot.frame;
                  stage = 1;
                  window.postMessage({ reel: { type: "override", nodeId: ${target.id}, props: { x: 222 } } }, "*");
                } else if (m.type === "drawn" && stage === 1) {
                  stage = 2;
                  window.postMessage({ reel: { type: "inspect", requestId: "pm2" } }, "*");
                } else if (m.type === "inspected" && m.requestId === "pm2" && stage === 2) {
                  const find = (list) => {
                    for (const n of list) {
                      if (n.id === ${target.id}) return n;
                      const c = find(n.children);
                      if (c) return c;
                    }
                    return null;
                  };
                  overriddenX = find(m.snapshot.nodes)?.props.x ?? -1;
                  stage = 3;
                  window.postMessage({ reel: { type: "capture", requestId: "pm3", format: "rgba" } }, "*");
                } else if (m.type === "captured" && m.requestId === "pm3" && stage === 3) {
                  clearTimeout(timer);
                  removeEventListener("message", onMsg);
                  resolve({ inspectedFrame, overriddenX, capturedW: m.width });
                }
              };
              addEventListener("message", onMsg);
              window.postMessage({ reel: { type: "inspect", requestId: "pm1", frame: 12 } }, "*");
            })`);
          expect(pm).toEqual({ inspectedFrame: 12, overriddenX: 222, capturedW: snap.config.width });
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }, 90_000);

  it("renders stills, sheets, and MP4 video via /api/render with SSE progress and supports cancel", async () => {
    const sse = subscribeEvents(studio.url);
    try {
      await new Promise((r) => setTimeout(r, 100));

      // 1. Still export
      const stillStart = await fetch(`${studio.url}api/render?id=0`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "still", frame: 10, output: "out/api-still.png" }),
      });
      expect(stillStart.status).toBe(202);
      const stillJob = (await stillStart.json()) as { jobId: string };
      const stillDone = await sse.waitFor((e) => e.type === "render-done" && e.jobId === stillJob.jobId, 45_000);
      expect(stillDone.status).toBe("done");
      expect(readFileSync(join(dir, "out/api-still.png")).subarray(0, 4).toString("hex")).toBe("89504e47");

      // 2. Contact sheet export
      const sheetStart = await fetch(`${studio.url}api/render?id=0`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "sheet", count: 4, output: "out/api-sheet.jpg" }),
      });
      expect(sheetStart.status).toBe(202);
      const sheetJob = (await sheetStart.json()) as { jobId: string };
      const sheetDone = await sse.waitFor((e) => e.type === "render-done" && e.jobId === sheetJob.jobId, 45_000);
      expect(sheetDone.status).toBe("done");
      expect(readFileSync(join(dir, "out/api-sheet.jpg")).subarray(0, 2).toString("hex")).toBe("ffd8");

      // 3. MP4 video export with progress events
      const vidStart = await fetch(`${studio.url}api/render?id=0`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "video",
          acceleration: "software",
          bitrate: "4M",
          content: "default",
          from: 0,
          to: 30,
          output: "out/api-video.mp4",
        }),
      });
      expect(vidStart.status).toBe(202);
      const vidJob = (await vidStart.json()) as { jobId: string };
      const vidDone = await sse.waitFor((e) => e.type === "render-done" && e.jobId === vidJob.jobId, 60_000);
      expect(vidDone.status).toBe("done");
      const progressEvents = sse.events.filter((e) => e.type === "render-progress" && e.jobId === vidJob.jobId);
      expect(progressEvents.length).toBeGreaterThanOrEqual(2);

      // Verify valid MP4 with 30 frames using mediabunny.
      const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(join(dir, "out/api-video.mp4")) });
      const track = await input.getPrimaryVideoTrack();
      const sink = new EncodedPacketSink(track!);
      let count = 0;
      for await (const packet of sink.packets()) {
        if (packet) count++;
      }
      input.dispose?.();
      expect(count).toBe(30);

      // 4. Cancel an in-flight long render (`long.ts` is index 3) via DELETE /api/render.
      const longStart = await fetch(`${studio.url}api/render?id=3`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "video", acceleration: "software", output: "out/cancelled.mp4" }),
      });
      expect(longStart.status).toBe(202);
      const longJob = (await longStart.json()) as { jobId: string };
      // Wait for encoding/starting then cancel immediately.
      await sse.waitFor((e) => e.type === "render-progress" && e.jobId === longJob.jobId, 30_000);
      const delRes = await fetch(`${studio.url}api/render?id=3&jobId=${longJob.jobId}`, { method: "DELETE" });
      expect(delRes.status).toBe(200);
      const delJson = (await delRes.json()) as { cancelled: string[] };
      expect(delJson.cancelled).toContain(longJob.jobId);
      const cancelDone = await sse.waitFor((e) => e.type === "render-done" && e.jobId === longJob.jobId, 30_000);
      expect(cancelDone.status).toBe("cancelled");
      expect(existsSync(join(dir, "out/cancelled.mp4"))).toBe(false);
    } finally {
      sse.close();
    }
  }, 120_000);

  it("starts the studio server via the `reel studio` CLI alias", async () => {
    const child = spawn(process.execPath, [bin, "studio", "scene.ts", "--port", "0", "--no-check", "--json"], { cwd: dir });
    try {
      const started = await new Promise<{ ok: boolean; url: string; compositions: { name: string }[] }>((resolve, reject) => {
        let out = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (d: string) => {
          out += d;
          if (out.includes("\n")) resolve(JSON.parse(out.split("\n")[0]!));
        });
        child.on("exit", (code) => reject(new Error(`reel studio exited (${code})`)));
      });
      expect(started.ok).toBe(true);
      expect(started.compositions.map((c) => c.name)).toEqual(["scene.ts"]);
      const res = await fetch(`${started.url}api/compositions`);
      expect(res.status).toBe(200);
    } finally {
      child.kill();
    }
  }, 30_000);
});
