// Input props: the schema builders, the field of a prop without one, the values a composition is
// set up with, Save's patch (`setDefaultProps`), the preset patch (`insertCode`), a pasted AI answer,
// and the standard prompt (the skill's copy kept equal to the source).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { boolean, color, image, inferField, inputProps, number, propFields, select, text } from "../src/schema.ts";
import { applyPatch, StudioError } from "../src/node/studio/patch.ts";
import { stripCodeFence } from "../src/node/studio/create.ts";
import { buildPrompt, REEL_PROMPT } from "../src/shared/prompt.ts";
import { readProps } from "../src/shared/props.ts";

const dir = mkdtempSync(join(tmpdir(), "reel-props-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the input props schema", () => {
  it("builds fields and infers the rest from the default values", () => {
    expect(text({ multiline: true })).toEqual({ type: "text", multiline: true });
    expect(number({ min: 0, max: 10 })).toEqual({ type: "number", min: 0, max: 10 });
    expect([color(), boolean(), image()].map((f) => f.type)).toEqual(["color", "boolean", "image"]);
    expect(select(["a", "b"], { label: "Mode" })).toEqual({ type: "select", options: ["a", "b"], label: "Mode" });
    expect(inferField(3)).toEqual({ type: "number" });
    expect(inferField(true)).toEqual({ type: "boolean" });
    expect(inferField("#ff0000")).toEqual({ type: "color" });
    expect(inferField("/poster.jpg")).toEqual({ type: "image" });
    expect(inferField("Hello")).toEqual({ type: "text" });
    expect(inferField("a\nb")).toEqual({ type: "text", multiline: true });
  });

  it("lists every prop of the defaults and the schema, a schema-only prop with an empty value", () => {
    const fields = propFields({ title: "Hi", size: 4 }, { size: number({ min: 2 }), mode: select(["x", "y"]) });
    expect(fields.map((f) => [f.name, f.field.type, f.value])).toEqual([
      ["title", "text", "Hi"],
      ["size", "number", 4],
      ["mode", "select", "x"],
    ]);
  });

  it("sets a composition up with the values passed that fit their fields, the defaults for the rest", () => {
    const composition = { props: { title: "Hi", size: 4, on: false, ink: "#ffffff", mode: "a" }, schema: { size: number({ min: 0, max: 10 }), mode: select(["a", "b"]) } };
    expect(inputProps(composition)).toEqual(composition.props);
    expect(inputProps(composition, { title: "Yo", size: 99, on: "yes", ink: "red", mode: "c", extra: 1 })).toEqual({ title: "Yo", size: 10, on: false, ink: "#ffffff", mode: "a" });
    expect(inputProps(composition, { size: "7", on: true, ink: "#000", mode: "b" })).toEqual({ title: "Hi", size: 7, on: true, ink: "#000", mode: "b" });
    expect(inputProps({})).toEqual({});
  });

  it("reads the player's ?props= and ignores what is not an object", () => {
    expect(readProps('{"title":"A"}')).toEqual({ title: "A" });
    expect(readProps("[1]")).toBeNull();
    expect(readProps("{oops")).toBeNull();
    expect(readProps(null)).toBeNull();
  });
});

const scene = `import { defineComposition } from "@js-stack/reel";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 90,
  props: {
    title: "Hello", // the big line
    size: 120,
  },
  setup(stage, props) {
    const title = stage.node({ text: props.title, fontSize: props.size });
    return (frame) => {
      title.alpha = frame / 90;
    };
  },
});
`;
const fixture = (name: string, text: string) => {
  const file = join(dir, name);
  writeFileSync(file, text, "utf8");
  return file;
};

describe("setDefaultProps", () => {
  it("writes each default in place, keeping comments, and adds new ones", () => {
    const file = fixture("defaults.ts", scene);
    const result = applyPatch({ op: "setDefaultProps", file, props: { title: "Bye \"you\"", size: 96, on: true } });
    expect(result.changed).toBe(true);
    const text = readFileSync(file, "utf8");
    expect(text).toContain('title: "Bye \\"you\\"", // the big line');
    expect(text).toContain("size: 96,");
    expect(text).toContain("on: true");
  });

  it("adds a props object when the config has none, and refuses one an expression computes", () => {
    const bare = fixture("bare.ts", scene.replace(/  props: \{[\s\S]*?\n  \},\n/, ""));
    applyPatch({ op: "setDefaultProps", file: bare, props: { title: "New" } });
    expect(readFileSync(bare, "utf8")).toContain('props: { title: "New" }');
    const computed = fixture("computed.ts", scene.replace(/  props: \{[\s\S]*?\n  \},\n/, "  props: DEFAULTS,\n").replace("export default", "const DEFAULTS = { title: \"x\" };\nexport default"));
    expect(() => applyPatch({ op: "setDefaultProps", file: computed, props: { title: "y" } })).toThrow(StudioError);
  });
});

describe("insertCode", () => {
  const block = `// Title (from the studio's presets)
$stage.sequence({ from: 0, durationInFrames: 30 }, (s) => {
  const t = s.node({ name: "Title", text: "Hi" });
  return (local) => {
    t.alpha = interpolate(local, [0, 10], [0, 1], { easing: Easing.out(Easing.cubic) });
  };
});`;

  it("puts the block before setup's return, with the setup's own stage name, and adds the imports", () => {
    const file = fixture("insert.ts", scene.replace("setup(stage, props)", "setup(st, props)").replace("stage.node", "st.node"));
    applyPatch({ op: "insertCode", file, code: block, imports: [{ from: "@js-stack/reel", names: ["Easing", "interpolate"] }, { from: "@js-stack/reel/charts", names: ["barChart"] }] });
    const text = readFileSync(file, "utf8");
    expect(text).toContain('import { defineComposition, Easing, interpolate } from "@js-stack/reel";\nimport { barChart } from "@js-stack/reel/charts";');
    expect(text).toContain("    st.sequence({ from: 0, durationInFrames: 30 }, (s) => {\n      const t = s.node(");
    expect(text.indexOf("st.sequence")).toBeLessThan(text.indexOf("return (frame)"));
    // Inserted again: the imports are there already.
    applyPatch({ op: "insertCode", file, code: block, imports: [{ from: "@js-stack/reel", names: ["Easing", "interpolate"] }] });
    const again = readFileSync(file, "utf8");
    expect(again.match(/import \{/g)).toHaveLength(2);
    expect(again.match(/st\.sequence/g)).toHaveLength(2);
  });

  it("refuses code that does not parse, and a file with no setup", () => {
    const file = fixture("broken.ts", scene);
    expect(() => applyPatch({ op: "insertCode", file, code: "$stage.node({" })).toThrow(/invalid syntax/);
    expect(readFileSync(file, "utf8")).toBe(scene);
    const none = fixture("none.ts", "export const x = 1;\n");
    expect(() => applyPatch({ op: "insertCode", file: none, code: "x;" })).toThrow(/setup/);
  });
});

describe("a pasted AI answer", () => {
  const code = 'import { defineComposition } from "@js-stack/reel";\nexport default defineComposition({ width: 2, height: 2, fps: 1, durationInFrames: 1, setup() {} });';
  it("takes a whole file as it is, a lone fence, and the composition's fence out of a reply", () => {
    expect(stripCodeFence(code)).toBe(`${code}\n`);
    expect(stripCodeFence("```ts\n" + code + "\n```")).toBe(`${code}\n`);
    const reply = `Here is the scene:\n\n\`\`\`bash\nreel render scene.ts\n\`\`\`\n\n\`\`\`typescript\n${code}\n\`\`\`\n\nI made the title bigger.`;
    expect(stripCodeFence(reply)).toBe(`${code}\n`);
  });
  it("keeps a file whose own text holds a fence", () => {
    const own = `${code}\nconst md = \`\n\`\`\`\nnot code\n\`\`\`\n\`;`;
    expect(stripCodeFence(own)).toBe(`${own}\n`);
  });
});

describe("the standard prompt", () => {
  it("adds the open scene, its props and the request", () => {
    const prompt = buildPrompt({ request: "Make it red", code: scene, file: "scene.ts", config: { width: 1920, height: 1080, fps: 30, durationInFrames: 90 }, props: { title: "Hello" }, schema: { title: { type: "text" } } });
    expect(prompt.startsWith(REEL_PROMPT)).toBe(true);
    expect(prompt).toContain("## The current scene (scene.ts): 1920x1080, 30 fps, 90 frames");
    expect(prompt).toContain(scene.trimEnd());
    expect(prompt).toContain('"title": "Hello"');
    expect(prompt.endsWith("## The request\n\nMake it red")).toBe(true);
    expect(buildPrompt({ request: "" })).toContain("Make a 10 second 1920x1080 title video.");
  });
  it("is the skill's copy, word for word", () => {
    const md = readFileSync(new URL("../skills/reel/reference/prompt.md", import.meta.url), "utf8");
    expect(md.split("<!-- prompt:start -->\n")[1]!.split("\n<!-- prompt:end -->")[0]).toBe(REEL_PROMPT);
  });
});
