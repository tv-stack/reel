// The agent-facing parts that need no browser: error JSON, the source map, the static checks,
// the frames of a sheet, templates and skills on disk.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { staticChecks } from "../src/node/check.ts";
import { ERROR_CODES, ReelError, errorJson } from "../src/node/errors.js";
import { addSkills, synthMusic, templates } from "../src/node/init.ts";
import { SourceMap } from "../src/node/sourcemap.ts";
import { sheetFrames } from "../src/shared/frames.ts";

const dir = mkdtempSync(join(tmpdir(), "reel-agent-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("errors", () => {
  it("have a code, a message and a hint, and keep their place", () => {
    const e = new ReelError("setup-failed", "boom", { file: join(process.cwd(), "a.ts"), line: 3, column: 2 });
    expect(errorJson(e)).toEqual({ code: "setup-failed", message: "boom", hint: ERROR_CODES["setup-failed"], file: "a.ts", line: 3, column: 2 });
  });

  it("classify errors without a code", () => {
    expect(errorJson(new Error("composition: fps must be > 0 (got 0)")).code).toBe("composition-invalid");
    expect(errorJson(new Error("something odd")).code).toBe("internal");
  });

  it("are all documented in the README", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    for (const code of Object.keys(ERROR_CODES)) expect(readme, code).toContain(`\`${code}\``);
  });

  it("every problem reel check can report is in the README and the skill", () => {
    // The codes are read from the checks' source, so a new check cannot ship undocumented.
    const src = ["../src/browser/check.ts", "../src/node/check.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    const codes = new Set([...src.matchAll(/code: "([a-z-]+)"/g)].map((m) => m[1]));
    expect(codes.size).toBeGreaterThan(10);
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const skill = readFileSync(new URL("../skills/reel/reference/check-codes.md", import.meta.url), "utf8");
    for (const code of codes) {
      expect(readme, code).toContain(`\`${code}\``);
      expect(skill, code).toContain(`\`${code}\``);
    }
  });
});

describe("source map", () => {
  it("maps a place in the bundle back to its source line", () => {
    // Line 1: nothing; line 2: column 0 maps to source 0, line 4 (0-based 3), column 2.
    const map = new SourceMap({ sources: ["/p/scene.ts"], mappings: ";AAGE" });
    expect(map.find(2, 1)).toEqual({ file: "/p/scene.ts", line: 4, column: 3 });
    expect(map.locate("Error\n    at setup (http://x/app.js:2:5)")).toEqual({ file: "/p/scene.ts", line: 4, column: 3 });
    expect(map.find(1, 1)).toBeNull();
  });
});

describe("static checks", () => {
  it("find clocks, Math.random and asset paths missing from public/", () => {
    const file = join(dir, "s.ts");
    writeFileSync(file, `// Math.random() in a comment is fine\nconst a = Math.random();\nconst b = Date.now();\nconst c = "/here.png";\nconst d = "/gone.png";\n`);
    writeFileSync(join(dir, "here.png"), "");
    const problems = staticChecks([file], dir);
    expect(problems.map((p) => [p.code, p.line])).toEqual([
      ["nondeterministic", 2],
      ["nondeterministic", 3],
      ["asset-missing", 5],
    ]);
  });
});

describe("sheet frames", () => {
  it("spreads a count evenly, first and last in, or takes every Nth", () => {
    expect(sheetFrames(0, 300, { count: 12 })).toEqual([0, 27, 54, 82, 109, 136, 163, 190, 217, 245, 272, 299]);
    expect(sheetFrames(0, 100, { every: 30 })).toEqual([0, 30, 60, 90]);
    expect(sheetFrames(10, 11, { count: 12 })).toEqual([10]);
  });
});

describe("templates and skills", () => {
  it("lists four templates, each with a README and a still", () => {
    const list = templates();
    expect(list.map((t) => t.name).toSorted()).toEqual(["film", "showcase", "stats", "title", "trailer"]);
    for (const t of list) {
      const root = new URL(`../templates/${t.name}/`, import.meta.url);
      expect(existsSync(new URL("README.md", root)), t.name).toBe(true);
      expect(existsSync(new URL("still.jpg", root)), t.name).toBe(true);
    }
  });

  it("installs the skills where agents read them", () => {
    const written = addSkills(join(dir, "project"));
    expect(written.some((d) => d.endsWith(".claude/skills/reel"))).toBe(true);
    expect(written.some((d) => d.endsWith(".agents/skills/reel"))).toBe(true);
    const skill = readFileSync(join(dir, "project/.claude/skills/reel/SKILL.md"), "utf8");
    expect(skill).toMatch(/^---\nname: reel\ndescription: /);
  });

  it("makes a valid WAV for the trailer's music", () => {
    const wav = synthMusic(0.1, 8000);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.readUInt32LE(40)).toBe(800 * 4);
  });
});
