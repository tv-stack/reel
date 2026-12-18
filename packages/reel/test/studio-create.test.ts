// Tests for creating new projects in Reel Studio (`POST /api/compositions`):
// - Name validation, path traversal / symlink / collision protection
// - Starter template generation (`blank`, `title`, `motion`) across aspect ratios and themes
// - Pasting / importing AI-generated `@js-stack/reel` code (TS & TSX, markdown fences, syntax/bundle errors)
// - Live Studio discovery, hot reload on newly created projects, empty-folder Studio startup
// - `reel check` passing with zero errors (and zero warnings on title/motion)
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChrome } from "../src/node/cdp.ts";
import { runCheck } from "../src/node/check.ts";
import { startPreview, type Preview } from "../src/node/preview.ts";
import { launch } from "../src/node/session.ts";
import {
  generateProjectCode,
  prepareFiles,
  prepareProject,
  stripCodeFence,
  validateImportedCode,
  validateProjectName,
} from "../src/node/studio/create.ts";
import { StudioError } from "../src/node/studio/patch.ts";

function hasChrome(): boolean {
  try {
    findChrome();
    return true;
  } catch {
    return false;
  }
}

const VALID_AI_CODE = `import { defineComposition, interpolate } from "@js-stack/reel";

export default defineComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 90,
  background: "#0f172a",
  setup(stage) {
    const headline = stage.node({
      name: "headline",
      x: 128,
      y: 280,
      w: 1024,
      text: "AI Generated Scene",
      fontSize: 64,
      lineHeight: 76,
      fontFamily: "sans-serif",
      wrap: true,
      maxLines: 2,
      color: "#ffffff",
    });
    return (frame) => {
      headline.alpha = interpolate(frame, [0, 12], [0.2, 1]);
    };
  },
});
`;

describe("studio project creation unit checks", () => {
  let root = "";
  let outside = "";

  beforeAll(() => {
    const top = realpathSync(mkdtempSync(join(tmpdir(), "reel-create-unit-")));
    root = join(top, "studio-root");
    outside = join(top, "outside");
    mkdirSync(join(root, "existing"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(root, "escape"));
  });

  afterAll(() => {
    rmSync(join(root, ".."), { recursive: true, force: true });
  });

  it("validates project names and rejects traversal, symlinks, reserved names, bad chars, and collisions", () => {
    expect(validateProjectName(root, "my-intro")).toMatchObject({ relDir: "my-intro", segments: ["my-intro"] });
    expect(validateProjectName(root, "campaigns/launch_01")).toMatchObject({ relDir: "campaigns/launch_01" });

    const expectErr = (name: unknown, code: string, status: number) => {
      try {
        validateProjectName(root, name);
        expect.fail(`expected ${JSON.stringify(name)} to fail`);
      } catch (e) {
        expect(e).toBeInstanceOf(StudioError);
        expect((e as StudioError).code).toBe(code);
        expect((e as StudioError).status).toBe(status);
      }
    };

    expectErr("", "path-invalid", 400);
    expectErr("   ", "path-invalid", 400);
    expectErr("../evil", "path-invalid", 403);
    expectErr("a/../../evil", "path-invalid", 403);
    expectErr("/etc/passwd", "path-invalid", 403);
    expectErr("foo\\bar", "path-invalid", 403);
    expectErr("C:foo", "path-invalid", 403);
    expectErr(".hidden", "path-invalid", 400);
    expectErr("node_modules", "path-invalid", 400);
    expectErr("a/public", "path-invalid", 400);
    expectErr("bad name!", "path-invalid", 400);
    expectErr("a/b/c/d", "path-invalid", 400);
    expectErr("existing", "project-exists", 409);
    expectErr("escape/child", "path-invalid", 403);
  });

  it("validates dimensions, fps, duration, and background hex colors", () => {
    const ok = prepareProject(root, {
      name: "vertical-demo",
      width: 1080,
      height: 1920,
      fps: 60,
      durationSeconds: 4,
      background: "#ffffff",
      template: "motion",
    });
    expect(ok.entryName).toBe("scene.ts");
    expect(ok.code).toContain("width: 1080");
    expect(ok.code).toContain("height: 1920");
    expect(ok.code).toContain("fps: 60");
    expect(ok.code).toContain("durationInFrames: 240");
    // Light background chooses dark ink for WCAG contrast.
    expect(ok.code).toContain('color: "#111111"');

    expect(() => prepareProject(root, { name: "odd-w", width: 1921, height: 1080 })).toThrow(/even integer/);
    expect(() => prepareProject(root, { name: "bad-fps", fps: 0 })).toThrow(/fps/);
    expect(() => prepareProject(root, { name: "bad-color", background: "red" })).toThrow(/background/);
    expect(() => prepareProject(root, { name: "bad-dur", durationSeconds: -2 })).toThrow(/durationSeconds/);
  });

  it("strips markdown code fences and validates pasted/imported AI code", () => {
    const fenced = "```ts\n" + VALID_AI_CODE + "```\n";
    expect(stripCodeFence(fenced)).toBe(VALID_AI_CODE);

    const tsResult = validateImportedCode(fenced);
    expect(tsResult.entryName).toBe("scene.ts");
    expect(tsResult.code).toBe(VALID_AI_CODE);

    const tsxResult = validateImportedCode(
      `import { defineReactComposition } from "@js-stack/reel/react";\nexport default defineReactComposition({ width: 1280, height: 720, fps: 30, durationInFrames: 60, component: () => <view /> });\n`,
    );
    expect(tsxResult.entryName).toBe("scene.tsx");

    expect(() => validateImportedCode("   ")).toThrow(StudioError);
    expect(() => validateImportedCode("export const x = 1;")).toThrow(/defineComposition/);
    expect(() => validateImportedCode("export default defineComposition({ width: 1281, height: 720, fps: 30, durationInFrames: 30, setup() {} });")).toThrow(/even/);
    try {
      validateImportedCode("import { defineComposition } from '@js-stack/reel';\nexport default defineComposition({\n  width: ,\n});");
      expect.fail("expected syntax-error");
    } catch (e) {
      expect(e).toBeInstanceOf(StudioError);
      expect((e as StudioError).code).toBe("syntax-error");
      expect((e as StudioError).details?.line).toBe(3);
    }
  });

  it("generates blank, title, and motion starter templates", () => {
    for (const template of ["blank", "title", "motion"] as const) {
      const code = generateProjectCode({
        template,
        title: "Launch Teaser",
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 150,
        background: "#101014",
      });
      expect(code).toContain("export default defineComposition(");
      if (template !== "blank") expect(code).toContain("Launch Teaser");
    }
  });
});

describe("POST /api/compositions server integration", () => {
  let dir = "";
  let studio: Preview;

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reel-studio-create-api-")));
    // Start Studio on an EMPTY directory: page: "studio" allows starting with 0 compositions!
    studio = await startPreview({
      paths: [dir],
      port: 0,
      cacheDir: join(dir, ".reel/cache"),
      check: false,
      page: "studio",
    });
  }, 30_000);

  afterAll(async () => {
    await studio?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("starts with zero compositions on an empty folder and creates a starter project end-to-end", async () => {
    const initial = (await (await fetch(`${studio.url}api/compositions`)).json()) as unknown[];
    expect(initial).toEqual([]);

    const res = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "launch-card",
        width: 1920,
        height: 1080,
        fps: 30,
        durationSeconds: 4,
        background: "#101014",
        template: "title",
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { ok: boolean; composition: { id: string; name: string; url: string; entry: string } };
    expect(body.ok).toBe(true);
    expect(body.composition.entry).toBe("scene.ts");
    expect(existsSync(join(dir, "launch-card/scene.ts"))).toBe(true);

    // Immediately listed and served.
    const list = (await (await fetch(`${studio.url}api/compositions`)).json()) as { id: string }[];
    expect(list.some((c) => c.id === body.composition.id)).toBe(true);

    const fileRes = await fetch(`${studio.url}api/file?id=${body.composition.id}`);
    expect(fileRes.status).toBe(200);
    const fileJson = (await fileRes.json()) as { text: string };
    expect(fileJson.text).toContain("Launch Card");
    expect(fileJson.text).toContain("durationInFrames: 120");

    const appJs = await fetch(`${body.composition.url}app.js`);
    expect(appJs.status).toBe(200);
    expect(await appJs.text()).toContain("Launch Card");

    // Duplicate folder rejected with 409.
    const dup = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "launch-card", template: "blank" }),
    });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: { code: string } }).error.code).toBe("project-exists");
  });

  it("imports valid AI-generated code (even with markdown fences) and rolls back cleanly on invalid code", async () => {
    // 1. Valid pasted AI code wrapped in markdown fence.
    const okRes = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "ai-promo",
        template: "code",
        code: "```ts\n" + VALID_AI_CODE + "```",
      }),
    });
    expect(okRes.status).toBe(201);
    const okBody = (await okRes.json()) as { ok: boolean; composition: { id: string; url: string } };
    expect(readFileSync(join(dir, "ai-promo/scene.ts"), "utf8")).toBe(VALID_AI_CODE);
    expect((await fetch(`${okBody.composition.url}app.js`)).status).toBe(200);

    // 2. Syntax error -> 400, no directory left behind.
    const syntaxRes = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "broken-syntax",
        template: "code",
        code: 'import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: ??? });',
      }),
    });
    expect(syntaxRes.status).toBe(400);
    expect(((await syntaxRes.json()) as { error: { code: string } }).error.code).toBe("syntax-error");
    expect(existsSync(join(dir, "broken-syntax"))).toBe(false);

    // 3. Unresolved import -> fails rolldown bundle, 400 `bundle-failed`, and nested folders cleaned up!
    const bundleRes = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "nested-broken/scene-a",
        template: "code",
        code: 'import { defineComposition } from "@js-stack/reel";\nimport missing from "./does-not-exist.ts";\nexport default defineComposition({ width: 640, height: 360, fps: 30, durationInFrames: 30, setup() { void missing; return () => {}; } });\n',
      }),
    });
    expect(bundleRes.status).toBe(400);
    expect(((await bundleRes.json()) as { error: { code: string } }).error.code).toBe("bundle-failed");
    expect(existsSync(join(dir, "nested-broken"))).toBe(false);

    // 4. Path traversal -> 403 `path-invalid`.
    const travRes = await fetch(`${studio.url}api/compositions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "../escape", template: "blank" }),
    });
    expect(travRes.status).toBe(403);
    expect(((await travRes.json()) as { error: { code: string } }).error.code).toBe("path-invalid");
  });
});

describe.skipIf(!hasChrome())("generated templates and imported code pass reel check", { timeout: 60_000 }, () => {
  let dir = "";

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "reel-create-check-")));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("title and motion pass with zero errors and zero warnings; blank and imported code pass with zero errors", async () => {
    const session = launch({ cacheDir: join(dir, ".reel/cache") });
    try {
      const cases = [
        { name: "t-16x9", template: "title" as const, width: 1920, height: 1080, fps: 30, durationInFrames: 60, background: "#101014", maxWarn: 0 },
        { name: "m-9x16", template: "motion" as const, width: 1080, height: 1920, fps: 30, durationInFrames: 60, background: "#f8fafc", maxWarn: 0 },
        { name: "b-1x1", template: "blank" as const, width: 1080, height: 1080, fps: 30, durationInFrames: 30, background: "#000000", maxWarn: 1 },
        { name: "ai-code", template: "code" as const, code: VALID_AI_CODE, maxWarn: 0 },
      ];
      for (const c of cases) {
        const prepared = prepareProject(dir, c);
        mkdirSync(prepared.dir, { recursive: true });
        writeFileSync(prepared.entry, prepared.code, "utf8");
        const report = await runCheck(() => session.open(prepared.entry, null), prepared.entry, null, {});
        expect(report.summary.errors, `${c.name}: ${JSON.stringify(report.problems)}`).toBe(0);
        expect(report.summary.warnings, `${c.name}: ${JSON.stringify(report.problems)}`).toBeLessThanOrEqual(c.maxWarn);
      }
    } finally {
      await session.close();
    }
  });
});

describe("a project's other files (a project pulled from a repository)", () => {
  const CODE = 'import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: 640, height: 360, fps: 30, durationInFrames: 30, setup() {} });\n';
  it("are checked and placed inside the project's folder", () => {
    const p = prepareProject("/root", { name: "pulled", template: "code", code: CODE, fileName: "scene.ts", files: { "data.json": "{}", "lib/colors.ts": "export const a = 1;", "scene.ts": "ignored: the code wins" } });
    expect(p.files).toEqual([
      { path: join("/root", "pulled", "data.json"), text: "{}" },
      { path: join("/root", "pulled", "lib", "colors.ts"), text: "export const a = 1;" },
    ]);
    expect(prepareProject("/root", { name: "plain", template: "title" }).files).toEqual([]);
  });

  it("refuse paths outside the folder, assets, other kinds and bad JSON", () => {
    const code = (files: unknown) => {
      try {
        prepareFiles("/root/p", "scene.ts", files);
        return "ok";
      } catch (e) {
        return (e as StudioError).code;
      }
    };
    expect(code({ "../x.ts": "" })).toBe("path-invalid");
    expect(code({ "/etc/x.ts": "" })).toBe("path-invalid");
    expect(code({ "public/a.json": "{}" })).toBe("path-invalid");
    expect(code({ "node_modules/a.js": "" })).toBe("path-invalid");
    expect(code({ ".env.json": "{}" })).toBe("path-invalid");
    expect(code({ "a.png": "x" })).toBe("path-invalid");
    expect(code({ "a.json": "{" })).toBe("syntax-error");
    expect(code({ "a.ts": 1 })).toBe("path-invalid");
    expect(code(["a.ts"])).toBe("path-invalid");
    expect(code(undefined)).toBe("ok");
  });
});
