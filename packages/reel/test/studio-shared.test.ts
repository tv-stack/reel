// Two compositions that share a file (a helper and a JSON data file): an edit of it through one of
// them, by the studio's own APIs, must reload the other too (its save is the studio's own, which the
// file watcher skips), and every composition hears which of its files changed.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startPreview, type Preview } from "../src/node/preview.ts";

interface Info {
  id: string;
  name: string;
  url: string;
  version: number;
}

const scene = (id: string) => `import { defineComposition } from "@js-stack/reel";
import { label } from "./shared.ts";
import data from "./data.json";
export default defineComposition({
  width: 320, height: 180, fps: 30, durationInFrames: 30,
  setup(stage) {
    stage.node({ x: 10, y: 10, text: label + ${JSON.stringify(id)}, fontSize: 20, color: "#ffffff" });
    stage.node({ x: 10, y: 50, text: data.title, fontSize: 20, color: "#ffffff" });
  },
});
`;

describe("compositions that share files", () => {
  let dir: string;
  let studio: Preview;
  const list = async () => (await (await fetch(`${studio.url}api/compositions`)).json()) as Info[];
  const post = async (path: string, body: unknown) => (await (await fetch(`${studio.url}${path}`, { method: "POST", body: JSON.stringify(body) })).json()) as Record<string, unknown>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "reel-studio-shared-"));
    mkdirSync(join(dir, "b"));
    writeFileSync(join(dir, "shared.ts"), `export const label = "one ";\n`);
    writeFileSync(join(dir, "data.json"), `{ "title": "Before" }\n`);
    writeFileSync(join(dir, "one.ts"), scene("one"));
    writeFileSync(join(dir, "two.ts"), scene("two"));
    writeFileSync(join(dir, "alone.ts"), scene("alone").replace(/import .*(shared|data).*\n/g, "").replace("label + ", "").replace("data.title", `"x"`));
    studio = await startPreview({ paths: [join(dir, "one.ts"), join(dir, "two.ts"), join(dir, "alone.ts")], port: 0, cacheDir: join(dir, ".reel/cache"), check: false });
  });
  afterAll(async () => {
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reloads the other composition after a file write", async () => {
    const before = await list();
    await post("api/file?id=0&path=shared.ts", { text: `export const label = "two ";\n` });
    const after = await list();
    expect(after[0]!.version).toBe(before[0]!.version + 1);
    expect(after[1]!.version).toBe(before[1]!.version + 1);
    expect(after[2]!.version).toBe(before[2]!.version);
    expect(await (await fetch(`${after[1]!.url}app.js`)).text()).toContain(`"two "`);
  });

  it("reloads the other composition after a patch of shared data", async () => {
    const before = await list();
    const line = readFileSync(join(dir, "one.ts"), "utf8").split("\n").findIndex((l) => l.includes("data.title")) + 1;
    const res = await post("api/patch?id=0", { op: "setProp", target: { file: "one.ts", line, column: 5 }, prop: "text", value: "After" });
    expect(res).toMatchObject({ ok: true, file: "data.json", changed: true });
    const after = await list();
    expect(after[1]!.version).toBe(before[1]!.version + 1);
    expect(after[2]!.version).toBe(before[2]!.version);
  });
});
