// Unit tests for the safe targeted AST source patcher (`src/node/studio/patch.ts`):
// Stage TS, Solid TSX, React TSX, JSON data bindings, expression protection, comment/formatting
// preservation, and SHA-1 etag conflict detection.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { applyPatch, etagOf, inspectAudio, inspectNodeSource, parseSourceFile, StudioError } from "../src/node/studio/patch.ts";

const dir = mkdtempSync(join(tmpdir(), "reel-studio-patch-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function writeFixture(name: string, content: string): string {
  const file = join(dir, name);
  writeFileSync(file, content, "utf8");
  return file;
}

function lineOf(src: string, needle: string): { line: number; column: number } {
  const idx = src.indexOf(needle);
  if (idx < 0) throw new Error(`needle not found: ${needle}`);
  const before = src.slice(0, idx);
  const lines = before.split("\n");
  return { line: lines.length, column: lines[lines.length - 1]!.length + 1 };
}

describe("studio AST patcher: Stage TS", () => {
  it("inspects literal, JSON data, and expression bindings (including dynamic pose assignments)", () => {
    writeFixture("stage-data.json", JSON.stringify({ title: "Hello Reel", badge: { label: "NEW" } }, null, 2) + "\n");
    const src = `// Top comment preserved
import { defineComposition, interpolate } from "@js-stack/reel";
import data from "./stage-data.json";

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 120,
  background: "#101820",
  setup(stage) {
    // Main heading
    const title = stage.node({
      x: 160,
      y: -40, // negative literal
      text: data.title,
      fontSize: 96,
      color: "#ffffff",
      wrap: true,
    });
    const badge = stage.node({ x: 160, y: 80, text: data.badge.label, fontSize: 32 });
    stage.sequence({ from: 30, durationInFrames: 60 }, (s) => {
      s.node({ x: 200, y: 500, text: "Act two", fontSize: 48 });
    });
    return (frame) => {
      title.x = interpolate(frame, [0, 30], [-200, 160]);
    };
  },
});
`;
    const file = writeFixture("stage-inspect.ts", src);
    const titleLoc = lineOf(src, "stage.node({");
    const info = inspectNodeSource(file, titleLoc.line, titleLoc.column);
    expect(info).not.toBeNull();
    expect(info!.syntax).toBe("stage-call");
    expect(info!.variableName).toBe("title");
    expect(info!.etag).toBe(etagOf(src));

    // `x` is overwritten in the returned pose function, so it must be classified as expression (protected).
    expect(info!.props.x?.kind).toBe("expression");
    expect(info!.props.x?.editable).toBe(false);
    expect(info!.props.x?.raw).toContain("interpolate");

    // Negative number, boolean, string literals are editable literals.
    expect(info!.props.y).toMatchObject({ kind: "literal", value: -40, editable: true });
    expect(info!.props.fontSize).toMatchObject({ kind: "literal", value: 96, editable: true });
    expect(info!.props.color).toMatchObject({ kind: "literal", value: "#ffffff", editable: true });
    expect(info!.props.wrap).toMatchObject({ kind: "literal", value: true, editable: true });

    // `text: data.title` is bound to the imported JSON file.
    expect(info!.props.text).toMatchObject({
      kind: "data",
      value: "Hello Reel",
      dataPath: ["title"],
      editable: true,
    });

    // Nested JSON path `data.badge.label`.
    const badgeLoc = lineOf(src, "const badge = stage.node");
    const badgeInfo = inspectNodeSource(file, badgeLoc.line, badgeLoc.column + 14);
    expect(badgeInfo!.props.text).toMatchObject({
      kind: "data",
      value: "NEW",
      dataPath: ["badge", "label"],
      editable: true,
    });
  });

  it("patches literal props, adds missing props, updates JSON data, protects expressions, and preserves comments", () => {
    const jsonFile = writeFixture("edit-data.json", JSON.stringify({ heading: "Original" }, null, 2) + "\n");
    const src = `// File header comment
import { defineComposition, interpolate } from "@js-stack/reel";
import data from "./edit-data.json";

export default defineComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 90,
  background: "#000000",
  setup(stage) {
    // Keep this comment intact!
    const title = stage.node({
      x: 100, // inline comment
      y: 200,
      text: data.heading,
      fontSize: 64, // font size comment
    });
    const staticBox = stage.node({ x: 50, y: 50, w: 100, h: 100, color: "#ff0000" });
    stage.sequence({ from: 15, durationInFrames: 45 }, (s) => {
      s.node({ x: 100, y: 400, text: "Inside sequence" });
    });
    return (frame) => {
      title.x = interpolate(frame, [0, 30], [0, 100]);
    };
  },
});
`;
    const file = writeFixture("stage-edit.ts", src);
    const titleLoc = lineOf(src, "stage.node({");

    // 1. Expression protection: editing `title.x` must fail with `expression-protected` (422).
    expect(() =>
      applyPatch({ op: "setProp", target: { file, ...titleLoc }, prop: "x", value: 999 }),
    ).toThrowError(StudioError);
    try {
      applyPatch({ op: "setProp", target: { file, ...titleLoc }, prop: "x", value: 999 });
    } catch (err) {
      expect((err as StudioError).code).toBe("expression-protected");
      expect((err as StudioError).status).toBe(422);
    }

    // 2. Edit literal `y` and insert new prop `color`, preserving comments.
    const r1 = applyPatch({ op: "setProp", target: { file, ...titleLoc }, prop: "y", value: 250 });
    expect(r1.changed).toBe(true);
    expect(r1.text).toContain("y: 250,");
    expect(r1.text).toContain("// Keep this comment intact!");
    expect(r1.text).toContain("x: 100, // inline comment");
    expect(r1.text).toContain("fontSize: 64, // font size comment");

    const r2 = applyPatch({ op: "setProp", target: { file, ...titleLoc }, prop: "color", value: "#00ff88" });
    expect(r2.text).toContain('color: "#00ff88"');
    expect(r2.text).toContain("// font size comment");

    // 3. Edit JSON-bound `text` updates `edit-data.json` while keeping `text: data.heading` in TS.
    const rData = applyPatch({ op: "setProp", target: { file, ...titleLoc }, prop: "text", value: "Updated Title" });
    expect(rData.file).toBe(jsonFile);
    expect(JSON.parse(readFileSync(jsonFile, "utf8"))).toEqual({ heading: "Updated Title" });
    expect(readFileSync(file, "utf8")).toContain("text: data.heading");

    // 4. Edit sequence timing (`from` and `durationInFrames`).
    const curSrc = readFileSync(file, "utf8");
    const seqLoc = lineOf(curSrc, "stage.sequence({");
    const rSeq = applyPatch({
      op: "setSequenceTiming",
      target: { file, ...seqLoc },
      from: 20,
      durationInFrames: 50,
    });
    expect(rSeq.text).toContain("stage.sequence({ from: 20, durationInFrames: 50 }");

    // 5. Edit composition config.
    const rCfg = applyPatch({
      op: "setConfig",
      file,
      config: { width: 1920, height: 1080, fps: 60, durationInFrames: 180, background: "#112233" },
    });
    expect(rCfg.text).toContain("width: 1920");
    expect(rCfg.text).toContain("height: 1080");
    expect(rCfg.text).toContain("fps: 60");
    expect(rCfg.text).toContain("durationInFrames: 180");
    expect(rCfg.text).toContain('background: "#112233"');

    // 6. Add node inside sequence (uses sequence callback's `s` parameter) and at end of setup before return.
    const cur2 = readFileSync(file, "utf8");
    const seqLoc2 = lineOf(cur2, "stage.sequence({");
    const rAddSeq = applyPatch({
      op: "addNode",
      file,
      anchor: { file, ...seqLoc2 },
      position: "inside",
      kind: "text",
      props: { x: 200, y: 460, text: "Added in seq", fontSize: 36 },
    });
    expect(rAddSeq.text).toContain('s.node({ x: 200, y: 460, text: "Added in seq", fontSize: 36 });');

    const rAddTop = applyPatch({
      op: "addNode",
      file,
      kind: "view",
      name: "pill",
      props: { x: 40, y: 40, w: 120, h: 40, color: "#ff7a00" },
    });
    expect(rAddTop.text).toContain('const pill = stage.node({ x: 40, y: 40, w: 120, h: 40, color: "#ff7a00" });');
    expect(rAddTop.text.indexOf("const pill")).toBeLessThan(rAddTop.text.indexOf("return (frame)"));

    // 7. Delete referenced variable `title` is refused (`node-referenced`), while unreferenced `staticBox` succeeds.
    const cur3 = readFileSync(file, "utf8");
    const titleLoc3 = lineOf(cur3, "stage.node({");
    try {
      applyPatch({ op: "deleteNode", target: { file, ...titleLoc3 } });
      expect.unreachable("should refuse deleting referenced node");
    } catch (err) {
      expect((err as StudioError).code).toBe("node-referenced");
    }

    const boxLoc = lineOf(cur3, "stage.node({ x: 50");
    const rDel = applyPatch({ op: "deleteNode", target: { file, ...boxLoc } });
    expect(rDel.text).not.toContain("staticBox");
    expect(rDel.text).toContain("// File header comment");
  });

  it("detects SHA-1 etag mismatches and leaves the file untouched", () => {
    const src = `import { defineComposition } from "@js-stack/reel";
export default defineComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 60,
  setup(stage) { stage.node({ x: 10, y: 20, w: 100, h: 50, color: "#ffffff" }); },
});
`;
    const file = writeFixture("etag.ts", src);
    const loc = lineOf(src, "stage.node(");
    const realEtag = etagOf(src);

    try {
      applyPatch({ op: "setProp", target: { file, ...loc }, prop: "x", value: 99 }, { expectedEtag: "0000deadbeef" });
      expect.unreachable("should throw etag-mismatch");
    } catch (err) {
      expect((err as StudioError).code).toBe("etag-mismatch");
      expect((err as StudioError).status).toBe(409);
      expect((err as StudioError).details?.currentEtag).toBe(realEtag);
    }
    expect(readFileSync(file, "utf8")).toBe(src);

    const ok = applyPatch({ op: "setProp", target: { file, ...loc }, prop: "x", value: 99 }, { expectedEtag: realEtag });
    expect(ok.previousEtag).toBe(realEtag);
    expect(ok.etag).not.toBe(realEtag);
    expect(ok.text).toContain("x: 99");
  });
});

describe("studio AST patcher: Solid TSX & React TSX", () => {
  it("inspects and patches Solid TSX elements, JSX text children, JSON data, and <Sequence>", () => {
    const jsonFile = writeFixture("solid-data.json", JSON.stringify({ headline: "Solid Hero" }, null, 2) + "\n");
    const src = `/** @jsxImportSource @js-stack/reel/solid */
import { interpolate } from "@js-stack/reel";
import { defineSolidComposition, Sequence, useCurrentFrame } from "@js-stack/reel/solid";
import data from "./solid-data.json";

export default defineSolidComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 120,
  component() {
    const frame = useCurrentFrame();
    return (
      <view w={1920} h={1080} color="#101820">
        {/* Heading comment */}
        <text x={interpolate(frame(), [0, 30], [0, 120])} y={180} text={data.headline} fontSize={80} color="#ffffff" wrap />
        <text x={120} y={320} fontSize={40} color="#cccccc">Subtitle text</text>
        <Sequence from={30} durationInFrames={60}>
          <view x={120} y={420} w={240} h={80} color="#ff7a00" />
        </Sequence>
      </view>
    );
  },
});
`;
    const file = writeFixture("solid-scene.tsx", src);
    const headingLoc = lineOf(src, "<text x={interpolate");
    const info = inspectNodeSource(file, headingLoc.line, headingLoc.column);
    expect(info!.syntax).toBe("jsx");
    expect(info!.tagName).toBe("text");
    expect(info!.props.x).toMatchObject({ kind: "expression", editable: false });
    expect(info!.props.y).toMatchObject({ kind: "literal", value: 180, editable: true });
    expect(info!.props.text).toMatchObject({ kind: "data", value: "Solid Hero", dataPath: ["headline"], editable: true });
    expect(info!.props.wrap).toMatchObject({ kind: "literal", value: true, editable: true });

    // Protect expression prop `x`.
    expect(() => applyPatch({ op: "setProp", target: { file, ...headingLoc }, prop: "x", value: 50 })).toThrowError(StudioError);

    // Update literal `y` and boolean shorthand `wrap` -> `false`.
    applyPatch({ op: "setProp", target: { file, ...headingLoc }, prop: "y", value: 210 });
    applyPatch({ op: "setProp", target: { file, ...headingLoc }, prop: "wrap", value: false });
    expect(readFileSync(file, "utf8")).toContain("y={210}");
    expect(readFileSync(file, "utf8")).toContain("wrap={false}");
    expect(readFileSync(file, "utf8")).toContain("{/* Heading comment */}");

    // Update JSON-bound `text` edits `solid-data.json`.
    const rJson = applyPatch({ op: "setProp", target: { file, ...headingLoc }, prop: "text", value: "New Solid Hero" });
    expect(rJson.file).toBe(jsonFile);
    expect(JSON.parse(readFileSync(jsonFile, "utf8")).headline).toBe("New Solid Hero");

    // Update JSXText child on `<text>Subtitle text</text>`.
    const subLoc = lineOf(readFileSync(file, "utf8"), "<text x={120}");
    const subInfo = inspectNodeSource(file, subLoc.line, subLoc.column);
    expect(subInfo!.props.text).toMatchObject({ kind: "literal", value: "Subtitle text", editable: true });
    applyPatch({ op: "setProp", target: { file, ...subLoc }, prop: "text", value: "Updated subtitle" });
    expect(readFileSync(file, "utf8")).toContain(">Updated subtitle</text>");

    // Update `<Sequence>` timing.
    const seqLoc = lineOf(readFileSync(file, "utf8"), "<Sequence");
    applyPatch({ op: "setSequenceTiming", target: { file, ...seqLoc }, from: 15, durationInFrames: 75 });
    expect(readFileSync(file, "utf8")).toContain("<Sequence from={15} durationInFrames={75}>");

    // Add node inside `<Sequence>` and delete the old box.
    const cur = readFileSync(file, "utf8");
    const seqLoc2 = lineOf(cur, "<Sequence");
    applyPatch({
      op: "addNode",
      file,
      anchor: { file, ...seqLoc2 },
      position: "inside",
      kind: "text",
      props: { x: 140, y: 440, text: "Badge", fontSize: 28, color: "#000000" },
    });
    expect(readFileSync(file, "utf8")).toContain('<text x={140} y={440} text="Badge" fontSize={28} color="#000000" />');

    const boxLoc = lineOf(readFileSync(file, "utf8"), "<view x={120}");
    applyPatch({ op: "deleteNode", target: { file, ...boxLoc } });
    expect(readFileSync(file, "utf8")).not.toContain("<view x={120}");
  });

  it("inspects and patches React TSX compositions including self-closing expansion and config edits", () => {
    const src = `/** @jsxImportSource @js-stack/reel/react */
import { interpolate } from "@js-stack/reel";
import { defineReactComposition, Sequence, useCurrentFrame } from "@js-stack/reel/react";

export default defineReactComposition({
  width: 1280,
  height: 720,
  fps: 30,
  durationInFrames: 90,
  component() {
    const frame = useCurrentFrame();
    return (
      <view w={1280} h={720} color="#0b1020">
        <text x={80} y={100} fontSize={64} color="#ffffff">React Title</text>
        <text x={80} y={200} alpha={interpolate(frame, [0, 20], [0, 1])}>Frame {frame}</text>
        <view x={80} y={300} w={200} h={100} color="#3366ff" />
        <Sequence from={20} durationInFrames={50}>
          <text x={80} y={460} color="#ffcc00">Act 2</text>
        </Sequence>
      </view>
    );
  },
});
`;
    const file = writeFixture("react-scene.tsx", src);

    // Dynamic mixed text children `Frame {frame}` must be protected as expression.
    const dynLoc = lineOf(src, "<text x={80} y={200}");
    const dynInfo = inspectNodeSource(file, dynLoc.line, dynLoc.column);
    expect(dynInfo!.props.alpha).toMatchObject({ kind: "expression", editable: false });
    expect(dynInfo!.props.text).toMatchObject({ kind: "expression", editable: false });
    expect(() => applyPatch({ op: "setProp", target: { file, ...dynLoc }, prop: "text", value: "Static" })).toThrowError(StudioError);

    // Add a child inside a self-closing `<view ... />` expands it to `<view ...>...</view>`.
    const boxLoc = lineOf(src, "<view x={80} y={300}");
    const expanded = applyPatch({
      op: "addNode",
      file,
      anchor: { file, ...boxLoc },
      position: "inside",
      kind: "text",
      props: { x: 16, y: 16, text: "Inside card", color: "#ffffff" },
    });
    expect(expanded.text).toContain('<text x={16} y={16} text="Inside card" color="#ffffff" />');
    expect(expanded.text).toContain("</view>");

    // Update React composition config.
    const cfgRes = applyPatch({ op: "setConfig", file, config: { durationInFrames: 150, content: "detail" } });
    expect(cfgRes.text).toContain("durationInFrames: 150");
    expect(cfgRes.text).toContain('content: "detail"');
  });
});

describe("studio AST patcher: edits that must not break the file", () => {
  const solid = (body: string) => `import { defineSolidComposition, Series } from "@js-stack/reel/solid";
import { TransitionSeries } from "@js-stack/reel/solid/transitions";
export default defineSolidComposition({ width: 100, height: 100, fps: 30, durationInFrames: 30, component: () => (
  <>
    ${body}
  </>
) });
`;
  const set = (file: string, src: string, needle: string, prop: string, value: unknown) =>
    applyPatch({ op: "setProp", target: { file, ...lineOf(src, needle) }, prop, value }).text;

  it("refuses JSX prop names that are not attribute names", () => {
    const src = solid("<view x={1} />");
    const file = writeFixture("names.tsx", src);
    for (const prop of ["x={1} y", "a b", "y={evil()} z", "", "a>"]) {
      expect(() => set(file, src, "<view", prop, 2), prop).toThrowError(StudioError);
      expect(() => applyPatch({ op: "addNode", file, kind: "view", props: { [prop]: 2 } }), prop).toThrowError(StudioError);
    }
    expect(readFileSync(file, "utf8")).toBe(src);
    expect(set(file, src, "<view", "y", 2)).toContain("<view x={1} y={2} />");
  });

  it("writes any string as a JSX prop or child without it ending early or changing", () => {
    const src = solid('<text x={1} name="t">Old</text>');
    for (const value of ['say "hi"', 'x" y=1 z="', "a\\b", "R&amp;D", "two\nlines", " spaced "]) {
      const file = writeFixture("strings.tsx", src);
      set(file, src, "<text", "name", value);
      const next = set(file, src, "<text", "text", value);
      const props = inspectNodeSource(file, 5, 5)!.props;
      expect(props.name, value).toMatchObject({ kind: "literal", value });
      expect(props.y, value).toBeUndefined();
      const plain = !/[&\n]|^ /.test(value);
      expect(next).toContain(`>${plain ? value : `{${JSON.stringify(value)}}`}</text>`);
    }
  });

  it("adds a property after one with a comment before its comma", () => {
    for (const tail of ["200 /* keep */,", "200 // keep, this\n      ,", "200 /* a */ /* b, c */ ,", "200 // keep, this"]) {
      const src = `import { defineComposition } from "@js-stack/reel";
export default defineComposition({ width: 100, height: 100, fps: 30, durationInFrames: 30,
  setup(stage) {
    stage.node({
      x: 100,
      y: ${tail}
    });
    return () => {};
  },
});
`;
      const file = writeFixture("comma.ts", src);
      const next = set(file, src, "stage.node", "w", 50);
      expect(next, tail).toContain("w: 50");
      expect(next, tail).toContain(/\/[*/].*/.exec(tail)![0].split("\n")[0]!.replace(/ ?,$/, ""));
    }
  });

  it("refuses `from` on a part whose start its series decides", () => {
    const src = solid("<Series><Series.Sequence durationInFrames={10} /></Series>\n    <TransitionSeries><TransitionSeries.Sequence durationInFrames={10} /></TransitionSeries>");
    const file = writeFixture("series.tsx", src);
    for (const tag of ["<Series.Sequence", "<TransitionSeries.Sequence"]) {
      const target = { file, ...lineOf(src, tag) };
      expect(() => applyPatch({ op: "setSequenceTiming", target, from: 20 }), tag).toThrowError(/computed by its parent/);
      expect(applyPatch({ op: "setSequenceTiming", target, durationInFrames: 12 }).text).toContain(`${tag} durationInFrames={12}`);
    }
    expect(readFileSync(file, "utf8")).not.toContain("from=");
  });

  it("edits the right place after Vietnamese text and emoji", () => {
    const src = solid('<text x={1} text="Chào buổi sáng 🎬👨‍👩‍👧" /><view x={2} />');
    const file = writeFixture("unicode.tsx", src);
    expect(set(file, src, "<view", "x", 30)).toBe(src.replace("x={2}", "x={30}"));
    const next = readFileSync(file, "utf8");
    expect(set(file, next, "<text", "text", "Tiếng Việt 🚀")).toContain('text="Tiếng Việt 🚀" /><view x={30} />');
  });
});

describe("setProps and the audio list", () => {
  const withFile = (src: string, run: (file: string, dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "reel-patch-multi-"));
    try {
      const file = join(dir, "scene.ts");
      writeFileSync(file, src);
      run(file, dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const head = `import { defineComposition } from "@js-stack/reel";\n`;

  it("writes several props in one edit, and none when one is computed", () => {
    withFile(`${head}export default defineComposition({ setup(stage) {\n  stage.node({ x: 1, y: 2, alpha: Math.sin(1) });\n} });\n`, (file) => {
      const target = { file, line: 3, column: 3 };
      const r = applyPatch({ op: "setProps", target, props: { x: 10, y: 20, w: 30 } });
      expect(r.text).toContain("{ x: 10, y: 20, alpha: Math.sin(1), w: 30 }");
      expect(readFileSync(file, "utf8")).toBe(r.text);
      expect(() => applyPatch({ op: "setProps", target, props: { x: 5, alpha: 1 } })).toThrow(/computed by an expression/);
      expect(readFileSync(file, "utf8")).toBe(r.text);
    });
  });

  it("writes several data props to the JSON file in one edit, and refuses a mix of files", () => {
    withFile(`${head}import data from "./data.json";\nexport default defineComposition({ setup(stage) {\n  stage.node({ x: data.x, y: data.y, w: 5 });\n} });\n`, (file, dir) => {
      writeFileSync(join(dir, "data.json"), `{ "x": 1, "y": 2 }\n`);
      const target = { file, line: 4, column: 3 };
      const r = applyPatch({ op: "setProps", target, props: { x: 7, y: 8 } });
      expect(JSON.parse(r.text)).toEqual({ x: 7, y: 8 });
      expect(r.previousEtag).not.toBe(r.etag);
      expect(() => applyPatch({ op: "setProps", target, props: { x: 1, y: 1 } }, { expectedDataEtag: r.previousEtag })).toThrow(/changed on disk/);
      expect(() => applyPatch({ op: "setProps", target, props: { x: 7, w: 8 } })).toThrow(/different files/);
    });
  });

  it("reads, sets, adds and deletes audio tracks", () => {
    withFile(`${head}export default defineComposition({\n  fps: 30,\n  audio: [\n    { src: "/a.mp3", volume: 0.8 },\n    { src: "/b.mp3", from: 30, fadeOut: 1 + 1 },\n  ],\n  setup() {},\n});\n`, (file) => {
      const info = inspectAudio(parseSourceFile(file))!;
      expect(info.map((p) => p!.src!.value)).toEqual(["/a.mp3", "/b.mp3"]);
      expect(info[1]!.fadeOut!.kind).toBe("expression");
      expect(applyPatch({ op: "setAudio", file, index: 0, props: { from: 15, volume: null } }).text).toContain(`{ src: "/a.mp3", from: 15 }`);
      expect(() => applyPatch({ op: "setAudio", file, index: 1, props: { fadeOut: 3 } })).toThrow(/computed/);
      expect(applyPatch({ op: "addAudio", file, props: { src: "/c.mp3" } }).text).toContain(`fadeOut: 1 + 1 },\n    { src: "/c.mp3" },\n  ]`);
      const left = applyPatch({ op: "deleteAudio", file, index: 0 }).text;
      expect(left).not.toContain("/a.mp3");
      expect(inspectAudio(parseSourceFile(file))).toHaveLength(2);
    });
    withFile(`${head}export default defineComposition({ fps: 30, setup() {} });\n`, (file) => {
      expect(inspectAudio(parseSourceFile(file))).toBeNull();
      expect(applyPatch({ op: "addAudio", file, props: { src: "/a.mp3" } }).text).toContain(`audio: [{ src: "/a.mp3" }]`);
    });
  });

  it("splits stage, JSX, and Series sequences cleanly while preserving valid syntax", () => {
    const stageSrc = `${head}export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 180,
  setup(stage) {
    stage.sequence({ from: 30, durationInFrames: 90 }, (s) => {
      s.node({ text: "Act", x: 100, y: 100 });
    });
    return () => {};
  },
});
`;
    withFile(stageSrc, (file) => {
      const stageRes = applyPatch({
        op: "splitSequence",
        target: { file, ...lineOf(stageSrc, "stage.sequence") },
        from: 70,
        firstDuration: 40,
        secondDuration: 50,
      });
      expect(stageRes.changed).toBe(true);
      expect(stageRes.text).toContain("stage.sequence({ from: 30, durationInFrames: 40 }");
      expect(stageRes.text).toContain("stage.sequence({ from: 70, durationInFrames: 50 }");
    });

    const jsxSrc = `import { defineSolidComposition, Sequence, Series } from "@js-stack/reel/solid";
export default defineSolidComposition({ width: 100, height: 100, fps: 30, durationInFrames: 120, component: () => (
  <>
    <Sequence from={10} durationInFrames={60}><text x={0}>Hi</text></Sequence>
    <Series><Series.Sequence durationInFrames={60}><view w={10} h={10} /></Series.Sequence></Series>
  </>
) });
`;
    const jsxFile = writeFixture("split-jsx.tsx", jsxSrc);
    const jsxRes = applyPatch({
      op: "splitSequence",
      target: { file: jsxFile, ...lineOf(jsxSrc, "<Sequence") },
      from: 35,
      firstDuration: 25,
      secondDuration: 35,
    });
    expect(jsxRes.text).toContain("<Sequence from={10} durationInFrames={25}>");
    expect(jsxRes.text).toContain("<Sequence from={35} durationInFrames={35}>");

    const seriesRes = applyPatch({
      op: "splitSequence",
      target: { file: jsxFile, ...lineOf(jsxRes.text, "<Series.Sequence") },
      from: 20,
      firstDuration: 20,
      secondDuration: 40,
    });
    expect(seriesRes.text).toContain("<Series.Sequence durationInFrames={20}>");
    expect(seriesRes.text).toContain("<Series.Sequence durationInFrames={40}>");
  });
});
