// What the studio server must never do: answer other websites, leave the project folder, lose a
// file on a bad or cancelled render, or fall over on a hostile request; and what it must keep
// right when requests overlap. Everything here happens in temporary folders.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from "mediabunny";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome, launchChrome, type CdpBrowser, type CdpPage } from "../src/node/cdp.ts";
import { startPreview, type Preview } from "../src/node/preview.ts";
import { renderVideo } from "../src/node/render.ts";
import { launch } from "../src/node/session.ts";
import { etagOf } from "../src/node/studio/patch.ts";
import type { NodeSnapshot, SceneSnapshot } from "../src/studio/protocol.ts";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));

function hasChrome(): boolean {
  try {
    findChrome();
    return true;
  } catch {
    return false;
  }
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: Record<string, unknown> & { error?: { code: string; message: string } };
}

/** A request with any Host, Origin and raw path (`fetch` sets those itself). `chunks` are sent without a length. */
function raw(
  base: string,
  path: string,
  o: { method?: string; headers?: Record<string, string>; body?: string; chunks?: () => Iterable<Buffer> } = {},
): Promise<Answer> {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    let answered = false;
    const req = request({ hostname, port, path, method: o.method ?? "GET", headers: o.headers }, (res) => {
      answered = true;
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (d: string) => (text += d));
      res.on("end", () => {
        let json = {};
        try {
          json = JSON.parse(text) as object;
        } catch {
          // Not a JSON answer.
        }
        resolve({ status: res.statusCode!, headers: res.headers, text, json });
        req.destroy();
      });
    });
    // The server closes the connection of a body it refuses while this side still writes.
    req.on("error", (e) => (answered ? undefined : reject(e)));
    if (o.chunks) {
      for (const c of o.chunks()) req.write(c);
      // Never ended: the answer must come before the body does.
      return;
    }
    if (o.headers?.["content-length"] && !o.body) {
      req.flushHeaders();
      return;
    }
    req.end(o.body);
  });
}

const SCENE = `import { defineComposition } from "@js-stack/reel";
import data from "./data.json";

export default defineComposition({
  width: 320,
  height: 180,
  fps: 30,
  durationInFrames: 60,
  setup(stage) {
    stage.node({ x: 10, y: 20, w: 50, h: 30, color: "#ff7a00" });
    stage.node({ x: 10, y: 90, text: data.title, fontSize: 24, color: "#ffffff" });
    return () => {};
  },
});
`;

describe("studio server safety", () => {
  let top = "";
  let dir = "";
  let outside = "";
  let studio: Preview;
  let player = "";
  const post = (path: string, body: unknown) => raw(studio.url, path, { method: "POST", body: JSON.stringify(body) });

  beforeAll(async () => {
    top = realpathSync(mkdtempSync(join(tmpdir(), "reel-studio-safety-")));
    dir = join(top, "project");
    outside = join(top, "outside");
    for (const d of [dir, outside, join(dir, "public/sub"), join(dir, ".git")]) mkdirSync(d, { recursive: true });
    writeFileSync(join(dir, "scene.ts"), SCENE);
    writeFileSync(join(dir, "data.json"), `{\n  "title": "Hi"\n}\n`);
    writeFileSync(join(dir, ".git/config.json"), "{}");
    writeFileSync(join(dir, "public/a.txt"), "asset");
    writeFileSync(join(outside, "secret.json"), `{"secret":true}`);
    symlinkSync(outside, join(dir, "link"));
    symlinkSync(join(outside, "secret.json"), join(dir, "secret.json"));
    symlinkSync(join(outside, "missing.json"), join(dir, "broken.json"));
    symlinkSync(join(dir, ".git"), join(dir, "repo"));
    symlinkSync(outside, join(dir, "public/link"));
    symlinkSync(join(dir, "public"), join(dir, "public/sub/loop"));
    symlinkSync(join(outside, "gone.png"), join(dir, "public/gone.png"));
    studio = await startPreview({ paths: [join(dir, "scene.ts")], port: 0, cacheDir: join(dir, ".reel/cache"), check: false });
    player = (JSON.parse((await raw(studio.url, "/api/compositions")).text) as { url: string }[])[0]!.url;
  }, 30_000);

  afterAll(async () => {
    await studio?.close();
    rmSync(top, { recursive: true, force: true });
  });

  it("answers no other website: not its Origin, and not its name for this machine", async () => {
    const { port } = new URL(studio.url);
    const text = JSON.stringify({ text: "stolen" });
    for (const origin of ["https://evil.example", "null", "http://localhost.evil.example", "http://127.0.0.1.evil.example:3700"]) {
      const read = await raw(studio.url, "/api/file?id=0", { headers: { origin } });
      expect(read.status, origin).toBe(403);
      expect(read.headers["access-control-allow-origin"]).toBeUndefined();
      expect(read.text).not.toContain("defineComposition");
      expect((await raw(studio.url, "/api/file?id=0", { method: "POST", headers: { origin }, body: text })).status).toBe(403);
      expect((await raw(studio.url, "/api/file?id=0", { method: "OPTIONS", headers: { origin } })).status).toBe(403);
      expect((await raw(player, "/a.txt", { headers: { origin } })).headers["access-control-allow-origin"]).toBeUndefined();
    }
    for (const host of ["evil.example", `evil.example:${port}`, "localhost.evil.example"]) {
      expect((await raw(studio.url, "/api/file?id=0", { headers: { host } })).status, host).toBe(403);
      expect((await raw(studio.url, "/api/file?id=0", { method: "POST", headers: { host }, body: text })).status).toBe(403);
      expect((await raw(player, "/app.js", { headers: { host } })).status).toBe(403);
    }
    expect(readFileSync(join(dir, "scene.ts"), "utf8")).toBe(SCENE);

    for (const origin of [`http://localhost:${port}`, "http://127.0.0.1:5173", "http://[::1]:4000"]) {
      const ok = await raw(studio.url, "/api/file?id=0", { headers: { origin, host: `localhost:${port}` } });
      expect(ok.status, origin).toBe(200);
      expect(ok.headers["access-control-allow-origin"]).toBe(origin);
      expect((await raw(player, "/a.txt", { headers: { origin } })).headers["access-control-allow-origin"]).toBe(origin);
    }
    for (const url of [studio.url, player]) expect((await raw(url, "/")).headers["content-security-policy"]).toContain("frame-ancestors");
  });

  it("survives paths that are not URLs", async () => {
    expect((await raw(studio.url, "//")).status).toBe(400);
    expect((await raw(player, "//")).status).toBe(400);
    expect((await raw(player, "/%")).status).toBe(400);
    expect((await raw(studio.url, "/api/compositions")).status).toBe(200);
  });

  it("follows symlinks before it decides a file is in the project", async () => {
    for (const path of ["link/secret.json", "secret.json", "broken.json", "link/new.json", "repo/config.json", ".git/config.json", ".GIT/config.json"]) {
      const q = `/api/file?id=0&path=${encodeURIComponent(path)}`;
      expect((await raw(studio.url, q)).status, path).toBe(403);
      expect((await post(q, { text: "{}" })).status, path).toBe(403);
      const patch = { op: "setProp", target: { file: path, line: 1, column: 1 }, prop: "x", value: 1 };
      expect((await post("/api/patch?id=0", patch)).status, path).toBe(403);
    }
    expect((await raw(studio.url, "/api/assets?id=0&name=link/new.png", { method: "POST", body: "x" })).status).toBe(403);
    expect((await raw(studio.url, "/api/assets?id=0&name=gone.png&overwrite=1", { method: "POST", body: "x" })).status).toBe(403);
    expect(readdirSync(outside)).toEqual(["secret.json"]);
    expect(readFileSync(join(outside, "secret.json"), "utf8")).toBe(`{"secret":true}`);
    expect(readFileSync(join(dir, ".git/config.json"), "utf8")).toBe("{}");

    const list = await raw(studio.url, "/api/assets?id=0");
    expect(list.status).toBe(200);
    expect((list.json.assets as { src: string }[]).map((a) => a.src)).toEqual(["/a.txt"]);
  });

  it("renders only to a video or image file inside the project", async () => {
    const bad = [".", "scene.ts", "data.json", "../out.mp4", "link/out.mp4", ".git/out.mp4", "repo/out.mp4", "node_modules/out.mp4", ".reel/out.mp4"];
    for (const output of bad) {
      const r = await post("/api/render?id=0", { kind: "video", output });
      expect([400, 403], `${output}: ${r.status}`).toContain(r.status);
    }
    expect((await post("/api/render?id=0", { kind: "still", output: "scene.ts" })).status).toBe(400);
    expect(readFileSync(join(dir, "scene.ts"), "utf8")).toBe(SCENE);
    expect((await raw(studio.url, "/api/render?id=0")).json.jobs).toEqual([]);
  });

  it("refuses a body over the limit without reading it all", async () => {
    const huge = { "content-length": String(300 * 1024 * 1024) };
    for (const path of ["/api/file?id=0", "/api/patch?id=0", "/api/assets?id=0&name=big.bin"]) {
      const r = await raw(studio.url, path, { method: "POST", headers: huge });
      expect(r.status, path).toBe(413);
      expect(r.json.error!.code).toBe("payload-too-large");
    }
    // Without a length, the bytes are counted as they come.
    const r = await raw(studio.url, "/api/file?id=0", {
      method: "POST",
      *chunks() {
        for (let i = 0; i < 11; i++) yield Buffer.alloc(1024 * 1024, 32);
      },
    });
    expect(r.status).toBe(413);
    expect((await raw(studio.url, "/api/compositions")).status).toBe(200);
  });

  it("does not write over a file that was deleted or JSON that changed since it was read", async () => {
    writeFileSync(join(dir, "extra.json"), "{}");
    const read = (await raw(studio.url, "/api/file?id=0&path=extra.json")).json as { etag?: string };
    rmSync(join(dir, "extra.json"));
    const gone = await post("/api/file?id=0&path=extra.json", { text: "{}", etag: read.etag });
    expect(gone.status).toBe(409);
    expect(existsSync(join(dir, "extra.json"))).toBe(false);

    const line = SCENE.split("\n").findIndex((l) => l.includes("data.title")) + 1;
    const patch = (value: string, dataEtag: string) =>
      post("/api/patch?id=0", { op: "setProp", target: { file: "scene.ts", line, column: 5 }, prop: "text", value, etag: etagOf(SCENE), dataEtag });
    const before = readFileSync(join(dir, "data.json"), "utf8");
    const edited = `{\n  "title": "Edited elsewhere"\n}\n`;
    writeFileSync(join(dir, "data.json"), edited);
    expect((await patch("Mine", etagOf(before))).status).toBe(409);
    expect(readFileSync(join(dir, "data.json"), "utf8")).toBe(edited);

    const ok = await patch("Mine", etagOf(edited));
    expect(ok.status).toBe(200);
    // `etag` is the file written; the source's own comes beside it for the next patch.
    expect(ok.json).toMatchObject({ file: "data.json", sourceEtag: etagOf(SCENE), etag: etagOf(readFileSync(join(dir, "data.json"), "utf8")) });
  });

  it("serves the last version written when writes overlap", async () => {
    // Each version imports one module less, so an older build takes longer than the one after it.
    const count = 6;
    for (let i = 0; i < count; i++) {
      writeFileSync(join(dir, `part${i}.ts`), `export const part${i} = [${Array.from({ length: 20_000 }, (_, k) => `"${i}-${k}"`).join(",")}];\n`);
    }
    const version = (n: number) =>
      Array.from({ length: count - n }, (_, i) => `import { part${i} } from "./part${i}.ts";\nconsole.log(part${i});\n`).join("") +
      SCENE.replace("x: 10, y: 20", `x: ${1001 + n}, y: 20`);
    for (let round = 0; round < 3; round++) {
      await Promise.all(
        Array.from({ length: count }, async (_, n) => {
          await new Promise((r) => setTimeout(r, n * 3));
          await post("/api/file?id=0&path=scene.ts", { text: version(n) });
        }),
      );
      const disk = /x: (\d+), y: 20/.exec(readFileSync(join(dir, "scene.ts"), "utf8"))![1];
      const served = /x: (\d+),\s*y: 20/.exec((await raw(player, "/app.js")).text)![1];
      expect(served, `round ${round}`).toBe(disk);
    }
  }, 60_000);
});

async function countFrames(file: string): Promise<number> {
  const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(file) });
  const track = await input.getPrimaryVideoTrack();
  let n = 0;
  for await (const p of new EncodedPacketSink(track!).packets()) if (p) n++;
  input.dispose();
  return n;
}

describe.skipIf(!hasChrome())("studio renders and player under overlap", () => {
  let dir = "";
  let studio: Preview;
  let comps: { id: string; name: string; url: string }[] = [];
  let browser: CdpBrowser;
  const idOf = (name: string) => comps.find((c) => c.name.endsWith(name))!;

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reel-studio-overlap-")));
    mkdirSync(join(dir, "public"));
    copyFileSync(join(fixtures, "public/tone.wav"), join(dir, "public/tone.wav"));
    for (const f of ["clip.ts", "react-transitions.tsx", "solid-transitions.tsx"]) copyFileSync(join(fixtures, f), join(dir, f));
    writeFileSync(
      join(dir, "sound.ts"),
      `import { defineComposition } from "@js-stack/reel";\nimport clip from "./clip.ts";\nexport default defineComposition({ ...clip, durationInFrames: 3000 });\n`,
    );
    writeFileSync(
      join(dir, "fails.ts"),
      `import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: 160, height: 90, fps: 30, durationInFrames: 30,\n  async setup() { await Promise.resolve(); throw new Error("no such poster"); } });\n`,
    );
    writeFileSync(
      join(dir, "poses.ts"),
      `import { defineComposition } from "@js-stack/reel";
export default defineComposition({ width: 160, height: 90, fps: 30, durationInFrames: 30, background: "#000000",
  setup(stage) {
    stage.node({ name: "box", x: 0, y: 0, w: 160, h: 20, color: "#ff0000" });
    return () => { const g = globalThis as { poses?: number }; g.poses = (g.poses ?? 0) + 1; };
  } });
`,
    );
    const names = ["sound.ts", "clip.ts", "fails.ts", "poses.ts", "react-transitions.tsx", "solid-transitions.tsx"];
    studio = await startPreview({ paths: names.map((n) => join(dir, n)), port: 0, cacheDir: join(dir, ".reel/cache"), check: false });
    comps = JSON.parse((await raw(studio.url, "/api/compositions")).text) as typeof comps;
    browser = await launchChrome(findChrome());
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const start = async (name: string, body: object) => {
    const r = await raw(studio.url, `/api/render?id=${idOf(name).id}`, { method: "POST", body: JSON.stringify(body) });
    expect(r.status, r.text).toBe(202);
    return r.json.jobId as string;
  };
  /** Polls a render job until `until` holds. */
  const job = async (name: string, jobId: string, until: (j: { status: string; encodedFrames: number; error?: object }) => boolean) => {
    for (let t = 0; t < 4000; t++) {
      const r = await raw(studio.url, `/api/render?id=${idOf(name).id}&jobId=${jobId}`);
      const j = r.json.job as { status: string; encodedFrames: number; error?: object };
      if (until(j)) return j;
      await new Promise((done) => setTimeout(done, 10));
    }
    throw new Error(`job ${jobId} did not get there`);
  };
  const cancel = (name: string, jobId: string) => raw(studio.url, `/api/render?id=${idOf(name).id}&jobId=${jobId}`, { method: "DELETE" });

  async function open(name: string): Promise<CdpPage> {
    const page = await browser.newPage();
    await page.navigate(idOf(name).url);
    await page.evaluate(`new Promise((ok) => { const t = () => (window.__reelPlayer ? ok(true) : setTimeout(t, 10)); t(); })`);
    return page;
  }

  it("keeps the last export when a render with audio is cancelled, and leaves no temporary file", async () => {
    mkdirSync(join(dir, "out"), { recursive: true });
    writeFileSync(join(dir, "out/sound.mp4"), "the last good export");
    for (const deterministic of [false, true]) {
      const id = await start("sound.ts", { kind: "video", output: "out/sound.mp4", deterministic });
      await job("sound.ts", id, (j) => j.encodedFrames > 0 || j.status !== "running");
      expect((await cancel("sound.ts", id)).json.cancelled).toEqual([id]);
      expect((await job("sound.ts", id, (j) => j.status !== "running")).status).toBe("cancelled");
      expect(readFileSync(join(dir, "out/sound.mp4"), "utf8")).toBe("the last good export");
      expect(readdirSync(join(dir, "out"))).toEqual(["sound.mp4"]);
    }
  }, 120_000);

  it("renders one composition twice at once, and cancels one job without the other", async () => {
    const [a, b, c] = await Promise.all([
      start("clip.ts", { kind: "video", output: "out/a.mp4" }),
      start("clip.ts", { kind: "video", output: "out/b.mp4", to: 45 }),
      start("sound.ts", { kind: "video", output: "out/c.mp4" }),
    ]);
    await job("sound.ts", c, (j) => j.encodedFrames > 0);
    await cancel("sound.ts", c);
    expect(await job("clip.ts", a, (j) => j.status !== "running")).toMatchObject({ status: "done" });
    expect(await job("clip.ts", b, (j) => j.status !== "running")).toMatchObject({ status: "done" });
    expect(await countFrames(join(dir, "out/a.mp4"))).toBe(60);
    expect(await countFrames(join(dir, "out/b.mp4"))).toBe(45);
    expect(existsSync(join(dir, "out/c.mp4"))).toBe(false);
  }, 120_000);

  it("renders again in the same session after a cancelled render", async () => {
    const session = launch({ cacheDir: join(dir, ".reel/cache") });
    try {
      const project = await session.open(join(dir, "sound.ts"), join(dir, "public"));
      const options = { acceleration: "software" as const, bitrate: 1e6, output: join(dir, "out/again.mp4") };
      const controller = new AbortController();
      const onProgress = (p: { encodedFrames: number }) => void (p.encodedFrames > 0 && controller.abort());
      await expect(renderVideo(project, { ...options, signal: controller.signal, onProgress })).rejects.toThrow("cancelled");
      expect(existsSync(options.output)).toBe(false);
      await renderVideo(project, { ...options, to: 30 });
      expect(await countFrames(options.output)).toBe(30);
      // Cancelled before it writes anything, a render leaves the file that was there.
      const early = new AbortController();
      const stop = (p: { phase: string }) => void (p.phase === "preparing" && early.abort());
      await expect(renderVideo(project, { ...options, signal: early.signal, onProgress: stop })).rejects.toThrow("cancelled");
      expect(await countFrames(options.output)).toBe(30);
    } finally {
      await session.close();
    }
  }, 120_000);

  it("does not bring a dragged node back after clear-overrides", async () => {
    const page = await open("poses.ts");
    const r = await page.evaluate(`(async () => {
      const p = window.__reelPlayer;
      const id = (await p.inspect(0)).nodes.find((n) => n.label === "box").id;
      // Delivered at once, so the ones after the first wait while its frame is drawn.
      const x = async (...commands) => {
        for (const reel of commands) window.dispatchEvent(new MessageEvent("message", { data: { reel } }));
        await new Promise((r) => setTimeout(r, 200));
        return (await p.inspect()).nodes.find((n) => n.id === id).props.x;
      };
      const drag = (x) => ({ type: "override", nodeId: id, props: { x } });
      return {
        all: await x({ type: "draw", frame: 1 }, drag(50), drag(60), { type: "clear-overrides" }),
        one: await x({ type: "draw", frame: 2 }, drag(70), { type: "clear-overrides", nodeIds: [id] }),
        again: await x({ type: "draw", frame: 3 }, drag(70), { type: "clear-overrides", nodeIds: [id] }, drag(80)),
      };
    })()`);
    expect(r).toEqual({ all: 0, one: 0, again: 80 });
    await page.close();
  }, 60_000);

  it("redraws a drag without posing the frame again, and captures rows from the top", async () => {
    const page = await open("poses.ts");
    const r = await page.evaluate(`(async () => {
      const p = window.__reelPlayer;
      const id = (await p.inspect(0)).nodes.find((n) => n.label === "box").id;
      const before = globalThis.poses;
      for (let i = 1; i <= 5; i++) await p.override(id, { x: i });
      const moved = (await p.inspect()).nodes.find((n) => n.id === id).props.x;
      await p.clearOverrides();
      const { rgba, width, height } = await p.capture("rgba");
      const at = (row) => [...new Uint8Array(rgba, (row * width + 2) * 4, 3)];
      return { moved, poses: globalThis.poses - before, top: at(5), bottom: at(height - 5) };
    })()`);
    expect(r).toEqual({ moved: 5, poses: 0, top: [255, 0, 0], bottom: [0, 0, 0] });
    await page.close();
  }, 60_000);

  it("reports a failed setup from a live inspect at once, with its message", async () => {
    const t0 = performance.now();
    const r = await raw(studio.url, `/api/inspect?id=${idOf("fails.ts").id}`, { method: "POST", body: JSON.stringify({ live: true }) });
    expect(r.status).toBe(500);
    expect(r.json.error!.message).toContain("no such poster");
    expect(performance.now() - t0).toBeLessThan(15_000);
  }, 60_000);

  it("finds the source of every <TransitionSeries.Sequence>", async () => {
    for (const name of ["react-transitions.tsx", "solid-transitions.tsx"]) {
      const page = await open(name);
      const snapshot = await page.evaluate<SceneSnapshot>("window.__reelPlayer.inspect(0)");
      const r = await raw(studio.url, `/api/inspect?id=${idOf(name).id}`, { method: "POST", body: JSON.stringify({ snapshot }) });
      const lines: number[] = [];
      const walk = (nodes: (NodeSnapshot & { source?: { tagName?: string; line: number } })[]) => {
        for (const n of nodes) {
          if (n.meta.kind === "sequence" && n.source?.tagName === "TransitionSeries.Sequence") lines.push(n.source.line);
          walk(n.children);
        }
      };
      walk(r.json.nodes as NodeSnapshot[]);
      const src = readFileSync(join(dir, name), "utf8").split("\n");
      expect(lines, name).toEqual(src.flatMap((l, i) => (l.includes("<TransitionSeries.Sequence") ? [i + 1] : [])));
      await page.close();
    }
  }, 60_000);
});
