// The browser backend in Node: projects in memory, bundled with rolldown's Node build and parsed with
// its parser (the page uses the WASM builds of the same), the shared studio code on virtual files.
import { beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "../client.ts";
import type { StudioEvent } from "../types.ts";
import { createBrowserBackend, entryOf, folderName, type Tools } from "./backend.ts";
import type { Rolldown } from "./compiler.ts";
import { setParser } from "./shims/rolldown-utils.ts";
import { memoryStore } from "./store.ts";
import { readZip } from "../../lib/zip.ts";

let tools: Tools;
beforeAll(async () => {
  // The real `rolldown/utils` (the app maps the name to the page's shim).
  const utils = (await import(/* @vite-ignore */ new URL("../../../node_modules/rolldown/dist/utils-index.mjs", import.meta.url).href)) as { parseSync: Parameters<typeof setParser>[0] };
  const { rolldown } = (await import("rolldown")) as unknown as { rolldown: Rolldown };
  tools = { rolldown, ready: () => setParser(utils.parseSync) };
});

const TEMPLATE = '<!doctype html><script type="module" src="%ENTRY%"></script>';

function backend() {
  let n = 0;
  const store = memoryStore();
  const events: StudioEvent[] = [];
  const b = createBrowserBackend({ store, base: "https://studio.test/reel-studio/", tools: async () => tools, pageTemplate: async () => TEMPLATE, newId: () => `p${++n}`, now: () => 1000 + n });
  b.api.events((e) => events.push(e), () => {}, () => {});
  return { ...b, store, events };
}

const SCENE = `import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 1280, height: 720, fps: 30, durationInFrames: 90, background: "#000000",
  props: { title: "Hello" },
  setup(stage, props) {
    const title = stage.node({ x: 100, y: 200, w: 800, text: props.title, fontSize: 64, color: "#ffffff" });
    return (frame) => {
      title.alpha = interpolate(frame, [0, 30], [0, 1]);
    };
  },
});
`;

describe("browser backend", () => {
  it("creates a project from a template, lists it and bundles it", async () => {
    const b = backend();
    const info = await b.api.createComposition({ name: "My Intro", template: "title", width: 1280, height: 720, fps: 30, durationInFrames: 90 });
    expect(info).toMatchObject({ id: "p1", name: "My Intro", entry: "scene.ts", url: "https://studio.test/reel-studio/project/p1/", version: 1, error: null });
    expect((await b.api.compositions()).map((c) => c.name)).toEqual(["My Intro"]);
    const page = await b.serve("p1", "");
    expect(page).toMatchObject({ status: 200, type: "text/html", body: '<!doctype html><script type="module" src="./app.js"></script>' });
    const app = await b.serve("p1", "app.js");
    expect(app.status).toBe(200);
    expect(String(app.body)).toContain('from "@js-stack/reel/studio-frame"');
    expect(String(await b.serve("p1", "render.js").then((r) => r.body))).toContain('from "@js-stack/reel/page-runtime"');
    await expect(b.api.createComposition({ name: "my intro", template: "blank" })).rejects.toMatchObject({ code: "project-exists", status: 409 });
  });

  it("imports pasted AI code from a fenced answer, and reports where code does not parse", async () => {
    const b = backend();
    const info = await b.api.createComposition({ name: "Pasted", template: "code", code: `Here you go:\n\n\`\`\`ts\n${SCENE}\`\`\`\n\nEnjoy.` });
    expect((await b.api.readFile(info.id, "scene.ts")).text).toBe(SCENE);
    const bad = await b.api.createComposition({ name: "Bad", template: "code", code: "export default defineComposition({ width: 2" }).catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect(bad).toMatchObject({ code: "syntax-error", details: { line: 2 } });
    const missing = await b.api.createComposition({ name: "Missing", template: "code", code: `import { x } from "lodash";\nconsole.log(x);\n${SCENE}` }).catch((e: unknown) => e);
    expect(missing).toMatchObject({ code: "bundle-failed" });
    expect((missing as ApiError).message).toContain("lodash");
  });

  it("patches the source as the server does: props, default props and inserted code, with etags", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Edit", template: "code", code: SCENE });
    const before = await b.api.readFile(id, "scene.ts");
    const target = { file: "scene.ts", line: 7, column: 19 };
    const moved = await b.api.patch(id, { op: "setProps", target, props: { x: 140, y: 260 } }, { etag: before.etag });
    expect(moved).toMatchObject({ file: "scene.ts", changed: true, previousEtag: before.etag, version: 2 });
    const after = await b.api.readFile(id, "scene.ts");
    expect(after.text).toContain("stage.node({ x: 140, y: 260, w: 800");
    expect(after.etag).toBe(moved.etag);
    expect(b.events.some((e) => e.type === "reload" && e.id === id && e.version === 2)).toBe(true);
    // An edit made from an older text is refused, as on disk.
    await expect(b.api.patch(id, { op: "setProps", target, props: { x: 1 } }, { etag: before.etag })).rejects.toMatchObject({ code: "etag-mismatch", status: 409 });
    await b.api.patch(id, { op: "setDefaultProps", file: "scene.ts", props: { title: "Saved" } }, { etag: after.etag });
    expect((await b.api.readFile(id, "scene.ts")).text).toContain('props: { title: "Saved" }');
    const inserted = await b.api.patch(id, { op: "insertCode", file: "scene.ts", code: 'const badge = stage.node({ x: 10, y: 10, w: 100, h: 40, color: "#ff0000", name: "badge" });', imports: [{ from: "@js-stack/reel", names: ["spring"] }] }, {});
    expect(inserted.changed).toBe(true);
    const text = (await b.api.readFile(id, "scene.ts")).text;
    expect(text).toContain('name: "badge"');
    expect(text).toMatch(/import \{ defineComposition, interpolate, spring \} from "@js-stack\/reel";/);
  });

  it("edits keyframes with the shared keyframe patcher", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Keys", template: "code", code: SCENE });
    await b.api.patch(id, { op: "setKeyframe", target: { file: "scene.ts", line: 7, column: 19 }, prop: "alpha", index: 1, frame: 45 }, {});
    expect((await b.api.readFile(id, "scene.ts")).text).toContain("interpolate(frame, [0, 45], [0, 1])");
    await b.api.patch(id, { op: "setEasing", target: { file: "scene.ts", line: 7, column: 19 }, prop: "alpha", easing: { kind: "out", curve: "cubic" } }, {});
    expect((await b.api.readFile(id, "scene.ts")).text).toContain("Easing.out(Easing.cubic)");
  });

  it("writes code with its etag, rebuilds, and reports a build that fails", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Code", template: "code", code: SCENE });
    const f = await b.api.readFile(id, "scene.ts");
    const broken = await b.api.writeFile(id, "scene.ts", `${f.text}\nconst = ;\n`, f.etag);
    expect(broken.version).toBe(1);
    const error = b.events.find((e) => e.type === "error");
    expect(error).toMatchObject({ type: "error", id, error: { code: "bundle-failed" } });
    const app = await b.serve(id, "app.js");
    expect(String(app.body)).toContain('code: "bundle-failed"');
    await expect(b.api.writeFile(id, "scene.ts", SCENE, f.etag)).rejects.toMatchObject({ code: "etag-mismatch" });
  });

  it("keeps uploads in public/ and serves them at the project's root", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Assets", template: "blank" });
    const asset = await b.api.upload(id, "poster.png", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }));
    expect(asset).toMatchObject({ src: "/poster.png", kind: "image", mime: "image/png", size: 4 });
    expect(await b.api.assets(id)).toEqual([asset]);
    await expect(b.api.upload(id, "poster.png", new Blob(["x"]))).rejects.toMatchObject({ code: "etag-mismatch" });
    await expect(b.api.upload(id, "../escape.png", new Blob(["x"]))).rejects.toMatchObject({ code: "path-invalid" });
    const served = await b.serve(id, "poster.png");
    expect(served).toMatchObject({ status: 200, type: "image/png" });
    expect((await b.serve(id, "nope.png")).status).toBe(404);
  });

  it("exports a project as a zip and imports it back, renames and removes", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Round Trip", template: "code", code: SCENE });
    await b.api.upload(id, "fonts/Inter.woff2", new Blob([new Uint8Array([1, 2, 3])]));
    const zip = await b.projects.exportZip(id);
    expect(zip.name).toBe("round-trip.zip");
    expect((await readZip(zip.blob)).map((e) => e.path)).toEqual(["public/fonts/Inter.woff2", "scene.ts"]);
    const copy = await b.projects.importZip(zip.blob, "Round Trip");
    expect(copy.name).toBe("Round Trip 2");
    expect((await b.api.readFile(copy.id, "scene.ts")).text).toBe(SCENE);
    expect((await b.api.assets(copy.id)).map((a) => a.src)).toEqual(["/fonts/Inter.woff2"]);
    await b.projects.rename(copy.id, "Copied");
    await expect(b.projects.rename(copy.id, "round trip")).rejects.toMatchObject({ code: "project-exists" });
    await b.projects.remove(id);
    expect((await b.api.compositions()).map((c) => c.name)).toEqual(["Copied"]);
  });

  it("maps a player error's stack to the project's source line", async () => {
    const b = backend();
    const { id } = await b.api.createComposition({ name: "Errors", template: "code", code: SCENE });
    const app = String((await b.serve(id, "app.js")).body);
    const line = app.split("\n").findIndex((l) => l.includes("interpolate(frame")) + 1;
    const mapped = await b.api.mapError(id, { code: "pose-failed", message: "boom\nmore", stack: `Error: boom\n    at pose (https://studio.test/reel-studio/project/${id}/app.js:${line}:20)` } as never);
    expect(mapped).toMatchObject({ code: "pose-failed", message: "boom", file: "scene.ts", line: 9 });
  });

  it("names folders and finds entries", () => {
    expect(folderName("Mùa Thu — Intro!")).toBe("mua-thu-intro");
    expect(entryOf(["public/scene.ts", "demo/scene.tsx", "README.md"])).toBe("demo/scene.tsx");
    expect(entryOf(["scene.ts", "demo/scene.tsx"])).toBe("scene.ts");
    expect(entryOf(["index.ts"])).toBeNull();
  });
});
